import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import type Stripe from "stripe";
import {
  getStripe,
  planForPriceId,
} from "./stripe.js";
import type { BillingInterval } from "./stripe.js";
import { PLAN_LIMITS } from "../plans.js";
import type { PaidPlanId } from "../plans.js";
import { billingChanged, paymentCollected, paymentRefunded } from "../partners/hooks.js";
import type { PaymentReversal } from "../partners/hooks.js";

export const PAID_PLAN_IDS: PaidPlanId[] = ["studio", "agency"];

/** "cus_x" from a string-or-expanded Stripe reference field. */
export function stripeIdOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value) {
    const id = (value as { id: unknown }).id;
    if (typeof id === "string") return id;
  }
  return "";
}

/**
 * Subscription period end in epoch seconds. Newer Stripe API versions carry
 * current_period_end on the subscription item; older ones on the subscription.
 */
export function periodEndOf(sub: Stripe.Subscription): number | null {
  const item = sub.items?.data?.[0] as { current_period_end?: number } | undefined;
  const top = (sub as unknown as { current_period_end?: number }).current_period_end;
  const seconds = item?.current_period_end ?? top;
  return typeof seconds === "number" ? seconds : null;
}

/** "month" | "year" from a Stripe recurring interval; null for anything else. */
function billingIntervalOf(value: unknown): BillingInterval | null {
  return value === "month" || value === "year" ? value : null;
}

/**
 * The org-doc field that stores the subscription's billing interval, beside
 * currentPeriodEnd. `{}` when the payload does not say (never clobbers).
 */
function intervalFieldOf(sub: Stripe.Subscription): { billingInterval?: BillingInterval } {
  const interval = billingIntervalOf(sub.items?.data?.[0]?.price?.recurring?.interval);
  return interval ? { billingInterval: interval } : {};
}

/**
 * Every limit field for a plan, ready to spread into an org update. A copy of
 * the whole PLAN_LIMITS entry on purpose: a hand-picked list is how
 * `deliverableLimit` was once left behind on every plan change.
 */
export function limitsOf(plan: keyof typeof PLAN_LIMITS) {
  return { ...PLAN_LIMITS[plan] };
}

/** Org ref for a subscription: metadata.orgId, else lookup by subscription id. */
export async function orgRefForSubscription(
  db: Firestore,
  sub: Stripe.Subscription
): Promise<DocumentReference | null> {
  const orgId = sub.metadata?.orgId;
  if (typeof orgId === "string" && orgId) return db.doc(`orgs/${orgId}`);
  const q = await db.collection("orgs").where("stripeSubscriptionId", "==", sub.id).limit(1).get();
  return q.empty ? null : q.docs[0].ref;
}

/** Org ref for a Stripe customer id (null when no org carries it). */
async function orgRefForCustomer(db: Firestore, customerId: string): Promise<DocumentReference | null> {
  const q = await db.collection("orgs").where("stripeCustomerId", "==", customerId).limit(1).get();
  return q.empty ? null : q.docs[0].ref;
}

/**
 * Idempotent org billing write: the billingEvents/{eventId} marker is created
 * in the same transaction as the org update, so a webhook replay is a no-op.
 * `reported` is what the change means to the partner feed (partners/hooks.ts);
 * its bookkeeping rides in the same transaction.
 */
export async function applyBillingUpdate(
  db: Firestore,
  event: Stripe.Event,
  orgRef: DocumentReference,
  updates: Record<string, unknown>,
  reported: { plan?: PaidPlanId; canceled?: boolean } = {}
): Promise<void> {
  const markerRef = db.doc(`billingEvents/${event.id}`);
  await db.runTransaction(async (tx) => {
    const [marker, org] = await Promise.all([tx.get(markerRef), tx.get(orgRef)]);
    if (marker.exists) {
      logger.info("stripe webhook: event already processed", { id: event.id, type: event.type });
      return;
    }
    tx.set(markerRef, {
      type: event.type,
      orgId: orgRef.id,
      processedAt: FieldValue.serverTimestamp(),
    });
    tx.update(orgRef, { ...updates, ...billingChanged(org, reported) });
  });
}

// ── Money in and out (the payment record, partners/payments.ts) ─────────────

/** Fields older Stripe API versions put on webhook payloads; newer ones moved or dropped them. */
interface LegacyInvoiceFields {
  subscription_details?: { metadata?: Record<string, string> | null } | null;
  payment_intent?: unknown;
}
interface LegacyLineFields {
  price?: { id?: string; recurring?: { interval?: string } | null } | null;
}

/** `invoice.paid`: record the collected payment. Touches nothing in the org's billing block. */
async function recordInvoicePayment(db: Firestore, event: Stripe.Event, invoice: Stripe.Invoice): Promise<void> {
  const legacy = invoice as unknown as LegacyInvoiceFields;
  if (!invoice.id || !(invoice.amount_paid > 0)) {
    // An invoice that collected nothing (a 100% coupon) is not a payment.
    logger.info("stripe webhook: invoice.paid with nothing collected", { id: event.id, invoice: invoice.id });
    return;
  }
  if (invoice.currency !== "usd") {
    logger.error("stripe webhook: invoice.paid in a currency other than USD — not recorded", {
      id: event.id, invoice: invoice.id, currency: invoice.currency,
    });
    return;
  }

  const metadata = invoice.parent?.subscription_details?.metadata ?? legacy.subscription_details?.metadata ?? {};
  const customerId = stripeIdOf(invoice.customer);
  const orgRef = metadata.orgId
    ? db.doc(`orgs/${metadata.orgId}`)
    : customerId ? await orgRefForCustomer(db, customerId) : null;
  if (!orgRef) {
    logger.error("stripe webhook: no org for paid invoice", { id: event.id, invoice: invoice.id });
    return;
  }

  // The line that was charged for: on a mid-cycle plan change the invoice also
  // carries a negative line crediting the old price.
  const lines = invoice.lines?.data ?? [];
  const line = lines.reduce<Stripe.InvoiceLineItem | undefined>(
    (best, candidate) => (!best || candidate.amount > best.amount ? candidate : best),
    undefined
  );
  const legacyPrice = (line as unknown as LegacyLineFields | undefined)?.price;
  const priceId = stripeIdOf(line?.pricing?.price_details?.price) || (legacyPrice?.id ?? "");

  const metaPlan = metadata.plan as PaidPlanId | undefined;
  const plan = (await planForPriceId(priceId)) ?? (metaPlan && PAID_PLAN_IDS.includes(metaPlan) ? metaPlan : null);
  // The interval, from the most to the least direct evidence: the price itself
  // (older payloads), what checkout stamped on the subscription, the length of
  // the period the line covers.
  const periodDays = line ? (line.period.end - line.period.start) / 86400 : 0;
  const interval =
    billingIntervalOf(legacyPrice?.recurring?.interval) ??
    billingIntervalOf(metadata.interval) ??
    (line ? (periodDays > 180 ? "year" : "month") : null);
  if (!plan || !interval) {
    logger.error("stripe webhook: paid invoice maps to no plan — not recorded", {
      id: event.id, invoice: invoice.id, priceId,
    });
    return;
  }

  const paidAt = invoice.status_transitions?.paid_at ?? event.created;
  await paymentCollected({
    paymentId: invoice.id,
    orgId: orgRef.id,
    plan,
    interval,
    amountCents: invoice.amount_paid,
    paidAt: new Date(paidAt * 1000),
    periodEnd: line ? new Date(line.period.end * 1000) : null,
    stripePaymentIntentId: stripeIdOf(legacy.payment_intent) || undefined,
  });
}

/**
 * A refund or lost dispute on a charge: append it to the payment that charge
 * paid. Found by the PaymentIntent stored with the payment when the invoice
 * payload carried it; otherwise Stripe is asked which invoice the intent paid.
 */
async function recordReversal(event: Stripe.Event, paymentIntentId: string, reversal: PaymentReversal): Promise<void> {
  if (!paymentIntentId) {
    logger.warn("stripe webhook: reversal without a payment intent — not recorded", { id: event.id });
    return;
  }
  if (await paymentRefunded({ stripePaymentIntentId: paymentIntentId }, reversal)) return;

  let invoiceId = "";
  try {
    const paid = await getStripe().invoicePayments.list({
      payment: { type: "payment_intent", payment_intent: paymentIntentId },
      limit: 1,
    });
    invoiceId = stripeIdOf(paid.data[0]?.invoice);
  } catch (err) {
    logger.warn("stripe webhook: invoice lookup for a reversal failed", { id: event.id, err });
  }
  if (!invoiceId || !(await paymentRefunded({ paymentId: invoiceId }, reversal))) {
    // E.g. a charge that predates the payment record, or one that is not a subscription invoice.
    logger.warn("stripe webhook: reversal matches no recorded payment", { id: event.id, type: event.type });
  }
}

/** Route a verified Stripe event to the matching org billing write. */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  const db = getFirestore();

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const orgId = session.metadata?.orgId;
      const plan = session.metadata?.plan as PaidPlanId | undefined;
      const subscriptionId = stripeIdOf(session.subscription);
      if (!orgId || !plan || !PAID_PLAN_IDS.includes(plan) || !subscriptionId) {
        logger.error("stripe webhook: checkout.session.completed missing metadata", {
          id: event.id, orgId, plan, subscriptionId,
        });
        return;
      }
      const sub = await getStripe().subscriptions.retrieve(subscriptionId);
      const end = periodEndOf(sub);
      const updates: Record<string, unknown> = {
        stripeCustomerId: stripeIdOf(session.customer),
        stripeSubscriptionId: subscriptionId,
        plan,
        ...limitsOf(plan),
        subscriptionStatus: "active",
        ...intervalFieldOf(sub),
      };
      if (end) updates.currentPeriodEnd = Timestamp.fromMillis(end * 1000);
      await applyBillingUpdate(db, event, db.doc(`orgs/${orgId}`), updates, { plan });
      return;
    }

    case "customer.subscription.updated": {
      const sub = event.data.object as Stripe.Subscription;
      const orgRef = await orgRefForSubscription(db, sub);
      if (!orgRef) {
        logger.error("stripe webhook: no org for subscription", { id: event.id, subscription: sub.id });
        return;
      }
      const priceId = sub.items?.data?.[0]?.price?.id ?? "";
      const plan = await planForPriceId(priceId);
      const end = periodEndOf(sub);
      const updates: Record<string, unknown> = {
        stripeSubscriptionId: sub.id,
        subscriptionStatus: sub.status,
        ...intervalFieldOf(sub),
      };
      if (plan) Object.assign(updates, { plan, ...limitsOf(plan) });
      else logger.warn("stripe webhook: unknown price id on subscription", { priceId, subscription: sub.id });
      if (end) updates.currentPeriodEnd = Timestamp.fromMillis(end * 1000);
      await applyBillingUpdate(db, event, orgRef, updates, plan ? { plan } : {});
      return;
    }

    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const orgRef = await orgRefForSubscription(db, sub);
      if (!orgRef) {
        logger.error("stripe webhook: no org for subscription", { id: event.id, subscription: sub.id });
        return;
      }
      await applyBillingUpdate(db, event, orgRef, {
        plan: "free",
        ...limitsOf("free"),
        subscriptionStatus: "canceled",
        stripeSubscriptionId: FieldValue.delete(),
      }, { canceled: true });
      return;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId = stripeIdOf(invoice.customer);
      if (!customerId) {
        logger.error("stripe webhook: invoice without customer", { id: event.id });
        return;
      }
      const orgRef = await orgRefForCustomer(db, customerId);
      if (!orgRef) {
        logger.error("stripe webhook: no org for customer", { id: event.id, customer: customerId });
        return;
      }
      await applyBillingUpdate(db, event, orgRef, { subscriptionStatus: "past_due" });
      return;
    }

    case "invoice.paid":
      await recordInvoicePayment(db, event, event.data.object as Stripe.Invoice);
      return;

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      await recordReversal(event, stripeIdOf(charge.payment_intent), {
        reason: "refund",
        // The running total is in the id, so each further partial refund is its own entry.
        id: `${charge.id}-${charge.amount_refunded}`,
        refundedTotalCents: charge.amount_refunded,
        at: new Date(event.created * 1000),
      });
      return;
    }

    case "charge.dispute.closed": {
      const dispute = event.data.object as Stripe.Dispute;
      if (dispute.status !== "lost") return;
      await recordReversal(event, stripeIdOf(dispute.payment_intent), {
        reason: "dispute",
        id: dispute.id,
        amountCents: dispute.amount,
        at: new Date(event.created * 1000),
      });
      return;
    }

    default:
      logger.info("stripe webhook: unhandled event type", { id: event.id, type: event.type });
  }
}

// NOTE: `syncSeatQuantity` was removed in the 2026-07-29 flat-rate revision
// (BUSINESS_MODEL §2). Plans are billed as one flat unit per workspace, so a
// subscription's quantity is always 1 and there is nothing to keep in sync.
// Pushing the seat count here would multiply the flat price by the team size.
// Seats are still counted on usage/current, but purely as a plan cap.
