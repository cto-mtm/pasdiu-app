import { Timestamp, getFirestore } from "firebase-admin/firestore";
import type { DocumentReference, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { PARTNER_PRODUCT_ID, ProductPayment } from "@pasdiu/shared";
import type { BillingInterval } from "../helpers/stripe.js";
import type { PaidPlanId } from "../plans.js";
import { FEED_PAGE, isAttributed, paidPeriodEndedFields, paymentCollectedFields } from "./accounts.js";

// The payment record. Every collected payment — attributed or not — is one doc
// in `payments`, keyed by the Stripe invoice id; refunds and lost disputes are
// appended to it. The feed reports the attributed ones. Pasdiu collects by
// card only: there is no manual rail here (routes.ts answers 422).
//
// `payments` has no match block in firestore.rules: functions-only.

const PAYMENTS = "payments";

/** A payment the Stripe webhook saw collected (`invoice.paid`). */
export interface CollectedPayment {
  /** The Stripe invoice id. */
  paymentId: string;
  orgId: string;
  plan: PaidPlanId;
  interval: BillingInterval;
  amountCents: number;
  paidAt: Date;
  /** End of the period this payment covers. */
  periodEnd: Date | null;
  /** Kept so a later refund or dispute on the charge finds this payment. */
  stripePaymentIntentId?: string;
}

/** Which payment a refund belongs to: its id (the invoice), or the PaymentIntent that paid it. */
export type PaymentMatch = { paymentId: string } | { stripePaymentIntentId: string };

/**
 * Money that went back. Stripe reports a refund as the charge's running total,
 * so a refund is given as that total and the entry is the part not yet recorded;
 * a lost dispute is its own amount.
 */
export type PaymentReversal =
  | { reason: "refund"; id: string; refundedTotalCents: number; at: Date }
  | { reason: "dispute"; id: string; amountCents: number; at: Date };

interface StoredRefund {
  id: string;
  amountCents: number;
  at: Timestamp;
  reason: "refund" | "dispute";
}

/** Record a collected payment once (a webhook replay is a no-op) and move the account's paid period. */
export async function paymentCollected(payment: CollectedPayment): Promise<void> {
  const db = getFirestore();
  const paymentRef = db.doc(`${PAYMENTS}/${payment.paymentId}`);
  const orgRef = db.doc(`orgs/${payment.orgId}`);

  await db.runTransaction(async (tx) => {
    const [existing, org] = await Promise.all([tx.get(paymentRef), tx.get(orgRef)]);
    if (existing.exists) return;
    if (!org.exists) {
      logger.error("payment not recorded: no such org", { paymentId: payment.paymentId, orgId: payment.orgId });
      return;
    }
    const now = Timestamp.now();
    const paidAt = Timestamp.fromDate(payment.paidAt);
    const periodEnd = payment.periodEnd ? Timestamp.fromDate(payment.periodEnd) : null;
    const attributed = isAttributed(org);
    tx.set(paymentRef, {
      orgId: payment.orgId,
      plan: payment.plan,
      interval: payment.interval,
      amountCents: payment.amountCents,
      feeCents: 0,
      currency: "USD",
      rail: "card",
      paidAt,
      periodEnd,
      refunds: [],
      attributed,
      updatedAt: now,
      ...(payment.stripePaymentIntentId ? { stripePaymentIntentId: payment.stripePaymentIntentId } : {}),
    });
    if (attributed) {
      tx.update(orgRef, paymentCollectedFields(org, { plan: payment.plan, interval: payment.interval, paidAt, periodEnd }, now));
    }
  });
}

async function findPayment(match: PaymentMatch): Promise<DocumentReference | null> {
  const db = getFirestore();
  if ("paymentId" in match) return db.doc(`${PAYMENTS}/${match.paymentId}`);
  const found = await db
    .collection(PAYMENTS)
    .where("stripePaymentIntentId", "==", match.stripePaymentIntentId)
    .limit(1)
    .get();
  return found.empty ? null : found.docs[0].ref;
}

/**
 * Append a refund or lost dispute to its payment (idempotent by entry id). A
 * payment refunded in full ends the account's paid period when it is the one
 * that paid for the current period. Returns false when no such payment is on record.
 */
export async function paymentRefunded(match: PaymentMatch, reversal: PaymentReversal): Promise<boolean> {
  const db = getFirestore();
  const paymentRef = await findPayment(match);
  if (!paymentRef) return false;

  return db.runTransaction(async (tx) => {
    const payment = await tx.get(paymentRef);
    if (!payment.exists) return false;
    const refunds = (payment.get("refunds") as StoredRefund[] | undefined) ?? [];
    if (refunds.some((refund) => refund.id === reversal.id)) return true;

    const amountCents = payment.get("amountCents") as number;
    const sum = (entries: StoredRefund[]) => entries.reduce((total, refund) => total + refund.amountCents, 0);
    const refundedBefore = sum(refunds);
    const asked =
      reversal.reason === "dispute"
        ? reversal.amountCents
        : reversal.refundedTotalCents - sum(refunds.filter((refund) => refund.reason === "refund"));
    // Never report more going back than came in.
    const entryCents = Math.min(asked, amountCents - refundedBefore);
    if (entryCents <= 0) return true;

    // Reads first (Firestore transactions): the account, when a full refund may end its paid period.
    const fullyRefunded = refundedBefore + entryCents === amountCents;
    const orgRef = db.doc(`orgs/${payment.get("orgId")}`);
    const org = payment.get("attributed") === true && fullyRefunded ? await tx.get(orgRef) : null;

    const now = Timestamp.now();
    const entry: StoredRefund = {
      id: reversal.id,
      amountCents: entryCents,
      at: Timestamp.fromDate(reversal.at),
      reason: reversal.reason,
    };
    tx.update(paymentRef, { refunds: [...refunds, entry], updatedAt: now });

    if (org && isAttributed(org)) {
      const paidUntil = org.get("partner.periodEnd") as Timestamp | null | undefined;
      const covered = payment.get("periodEnd") as Timestamp | null | undefined;
      if (paidUntil && (!covered || covered.isEqual(paidUntil))) tx.update(orgRef, paidPeriodEndedFields(now));
    }
    return true;
  });
}

/** Collected payments on attributed accounts changed since the cursor: `updatedAt >= since`, ascending, one page. */
export async function listPayments(since: Date): Promise<ProductPayment[]> {
  const snap = await getFirestore()
    .collection(PAYMENTS)
    .where("attributed", "==", true)
    .where("updatedAt", ">=", Timestamp.fromDate(since))
    .orderBy("updatedAt")
    .limit(FEED_PAGE)
    .get();
  return snap.docs.map(toProductPayment);
}

const iso = (value: Timestamp): string => value.toDate().toISOString();

function toProductPayment(doc: QueryDocumentSnapshot): ProductPayment {
  const data = doc.data();
  return ProductPayment.parse({
    product: PARTNER_PRODUCT_ID,
    paymentId: doc.id,
    accountId: data.orgId,
    plan: data.plan,
    interval: data.interval,
    amountCents: data.amountCents,
    feeCents: data.feeCents,
    currency: data.currency,
    rail: data.rail,
    paidAt: iso(data.paidAt),
    refunds: (data.refunds as StoredRefund[]).map((refund) => ({ ...refund, at: iso(refund.at) })),
    updatedAt: iso(data.updatedAt),
  });
}
