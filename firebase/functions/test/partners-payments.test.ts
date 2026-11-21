// The partner API (src/partners/) — money: the Stripe webhook's payment record
// (`invoice.paid`), refunds and lost disputes, what they do to the account the
// hub sees, and the payments feed.
//
// Same approach as billing.test.ts: Stripe is NOT mocked — events are
// minimal-but-realistic JSON signed OFFLINE and POSTed to the real webhook.
// Not covered here because it needs the network: a refund whose payment
// carried no PaymentIntent (the handler then asks Stripe which invoice the
// intent paid), and the Checkout session itself.
import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { getFirestore } from "firebase-admin/firestore";
import { ProductAccount, ProductPayment } from "@pasdiu/shared";
import { PLAN_LIMITS } from "../src/plans.js";
import {
  clearFirestore,
  partnerGet,
  partnerPost,
  postWebhook,
  seedOrg,
  seedPayment,
  stripeEnv,
  stripeSignature,
} from "./helpers.js";

const FAKE_ENV = {
  STRIPE_SECRET_KEY: "sk_test_offline_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  STRIPE_PRICE_STUDIO_MONTHLY: "price_studio_m",
  STRIPE_PRICE_STUDIO_ANNUAL: "price_studio_y",
  STRIPE_PRICE_AGENCY_MONTHLY: "price_agency_m",
  STRIPE_PRICE_AGENCY_ANNUAL: "price_agency_y",
} as const;

const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);
const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString();

let restore: () => void;
beforeAll(() => {
  restore = stripeEnv({ ...FAKE_ENV });
});
afterAll(() => restore());

beforeEach(async () => {
  await clearFirestore();
});

const db = () => getFirestore();

/** Sign with the configured secret and POST the exact payload bytes. */
const send = (payload: string) => postWebhook(payload, stripeSignature(payload, FAKE_ENV.STRIPE_WEBHOOK_SECRET));

interface InvoiceOpts {
  eventId: string;
  invoiceId: string;
  orgId?: string;
  customerId?: string;
  priceId?: string;
  amountPaid?: number;
  currency?: string;
  paymentIntent?: string;
  paidAt?: number;
  periodStart?: number;
  periodEnd?: number;
  metadata?: Record<string, string>;
}

/** `invoice.paid` as current Stripe API versions send it (parent.subscription_details, lines[].pricing). */
function invoicePaid(o: InvoiceOpts): string {
  const start = o.periodStart ?? NOW;
  return JSON.stringify({
    id: o.eventId,
    object: "event",
    type: "invoice.paid",
    created: NOW,
    data: {
      object: {
        id: o.invoiceId,
        object: "invoice",
        customer: o.customerId ?? "cus_test",
        currency: o.currency ?? "usd",
        amount_paid: o.amountPaid ?? 4900,
        status: "paid",
        status_transitions: { paid_at: o.paidAt ?? NOW },
        // Not on current API versions; present here so refunds resolve offline.
        ...(o.paymentIntent ? { payment_intent: o.paymentIntent } : {}),
        parent: {
          type: "subscription_details",
          subscription_details: {
            subscription: "sub_test",
            metadata: o.metadata ?? (o.orgId ? { orgId: o.orgId, plan: "studio", interval: "month" } : {}),
          },
        },
        lines: {
          data: [
            {
              id: "il_test",
              amount: o.amountPaid ?? 4900,
              period: { start, end: o.periodEnd ?? start + 30 * DAY },
              pricing: {
                type: "price_details",
                price_details: { price: o.priceId ?? FAKE_ENV.STRIPE_PRICE_STUDIO_MONTHLY, product: "prod_test" },
              },
            },
          ],
        },
      },
    },
  });
}

function chargeRefunded(eventId: string, paymentIntent: string, refundedTotal: number, chargeId = "ch_test"): string {
  return JSON.stringify({
    id: eventId,
    object: "event",
    type: "charge.refunded",
    created: NOW,
    data: {
      object: { id: chargeId, object: "charge", payment_intent: paymentIntent, amount: 4900, amount_refunded: refundedTotal },
    },
  });
}

function disputeClosed(eventId: string, paymentIntent: string, status: "lost" | "won", amount = 4900): string {
  return JSON.stringify({
    id: eventId,
    object: "event",
    type: "charge.dispute.closed",
    created: NOW,
    data: {
      object: { id: "dp_test", object: "dispute", status, amount, charge: "ch_test", payment_intent: paymentIntent },
    },
  });
}

/** Open an attributed account through the partner API. */
async function openAccount(ownerEmail = "owner@pay.test"): Promise<string> {
  const res = await partnerPost("/accounts", {
    plan: "agency", // opened for Agency; what they then PAY for is what gets reported
    businessName: "Pay Studio",
    ownerName: "Owner",
    ownerEmail,
    whatsapp: null,
    partnerId: "partner-1",
    managerId: null,
    source: "rep",
  });
  expect(res.status).toBe(201);
  return res.body.accountId as string;
}

async function accountOf(accountId: string): Promise<ProductAccount> {
  const res = await partnerGet("/accounts");
  expect(res.status).toBe(200);
  const rows = (res.body.accounts as unknown[]).map((row) => ProductAccount.parse(row));
  return rows.find((row) => row.accountId === accountId)!;
}

async function paymentsFeed(since?: string): Promise<ProductPayment[]> {
  const res = await partnerGet(`/payments${since ? `?since=${encodeURIComponent(since)}` : ""}`);
  expect(res.status).toBe(200);
  return (res.body.payments as unknown[]).map((row) => ProductPayment.parse(row));
}

// ── invoice.paid ────────────────────────────────────────────────────────────

describe("invoice.paid records the payment", () => {
  it("writes one payment, reports it in the feed, and starts the account's paid period", async () => {
    const accountId = await openAccount();
    const before = await accountOf(accountId);
    expect(before.plan).toBe("agency");

    const res = await send(invoicePaid({ eventId: "evt_pp1", invoiceId: "in_pp1", orgId: accountId, paymentIntent: "pi_pp1" }));
    expect(res.status).toBe(200);

    const payments = await paymentsFeed();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      product: "pasdiu",
      paymentId: "in_pp1",
      accountId,
      plan: "studio",
      interval: "month",
      amountCents: 4900,
      feeCents: 0,
      currency: "USD",
      rail: "card",
      paidAt: isoOf(NOW),
      refunds: [],
    });

    const stored = await db().doc("payments/in_pp1").get();
    expect(stored.get("attributed")).toBe(true);
    expect(stored.get("stripePaymentIntentId")).toBe("pi_pp1");

    const after = await accountOf(accountId);
    expect(after).toMatchObject({
      plan: "studio", // the plan paid for replaces the plan it was opened for
      interval: "month",
      firstPaidAt: isoOf(NOW),
      periodEnd: isoOf(NOW + 30 * DAY),
      canceledAt: null,
    });
    expect(after.updatedAt > before.updatedAt).toBe(true);
    expect(after.attribution).toEqual(before.attribution);

    // Existing billing behaviour is untouched: invoice.paid moves no entitlement.
    const org = await db().doc(`orgs/${accountId}`).get();
    expect(org.get("plan")).toBe("free");
    expect(org.get("seatLimit")).toBe(PLAN_LIMITS.free.seatLimit);
    expect(org.get("subscriptionStatus")).toBe("none");
  });

  it("is idempotent: Stripe replaying or re-sending the invoice changes nothing", async () => {
    const accountId = await openAccount();
    await send(invoicePaid({ eventId: "evt_pp2", invoiceId: "in_pp2", orgId: accountId }));
    const first = { payment: (await paymentsFeed())[0], account: await accountOf(accountId) };

    expect((await send(invoicePaid({ eventId: "evt_pp2", invoiceId: "in_pp2", orgId: accountId }))).status).toBe(200);
    expect((await send(invoicePaid({ eventId: "evt_pp2b", invoiceId: "in_pp2", orgId: accountId, amountPaid: 9999 }))).status).toBe(200);

    expect(await paymentsFeed()).toEqual([first.payment]);
    expect(await accountOf(accountId)).toEqual(first.account);
  });

  it("a renewal is another payment: the period moves, firstPaidAt does not", async () => {
    const accountId = await openAccount();
    await send(invoicePaid({ eventId: "evt_pp3a", invoiceId: "in_pp3a", orgId: accountId, paidAt: NOW - 30 * DAY, periodStart: NOW - 30 * DAY }));
    await send(invoicePaid({ eventId: "evt_pp3b", invoiceId: "in_pp3b", orgId: accountId, paidAt: NOW, periodStart: NOW }));

    expect((await paymentsFeed()).map((p) => p.paymentId)).toEqual(["in_pp3a", "in_pp3b"]);
    expect(await accountOf(accountId)).toMatchObject({
      firstPaidAt: isoOf(NOW - 30 * DAY),
      periodEnd: isoOf(NOW + 30 * DAY),
    });
  });

  it("reads plan and interval from the price: an annual Agency invoice", async () => {
    const accountId = await openAccount();
    await send(invoicePaid({
      eventId: "evt_pp4", invoiceId: "in_pp4", orgId: accountId, amountPaid: 149000,
      priceId: FAKE_ENV.STRIPE_PRICE_AGENCY_ANNUAL, periodEnd: NOW + 365 * DAY,
      metadata: { orgId: accountId, plan: "agency", interval: "year" },
    }));
    expect((await paymentsFeed())[0]).toMatchObject({ plan: "agency", interval: "year", amountCents: 149000 });
    expect(await accountOf(accountId)).toMatchObject({ plan: "agency", interval: "year", periodEnd: isoOf(NOW + 365 * DAY) });
  });

  it("without subscription metadata, finds the org by its Stripe customer and the interval by the period paid", async () => {
    // A subscription created before checkout stamped orgId/interval on it.
    const accountId = await openAccount();
    await db().doc(`orgs/${accountId}`).update({ stripeCustomerId: "cus_legacy" });
    await send(invoicePaid({
      eventId: "evt_pp5", invoiceId: "in_pp5", customerId: "cus_legacy", metadata: {},
      priceId: FAKE_ENV.STRIPE_PRICE_STUDIO_ANNUAL, amountPaid: 49000, periodEnd: NOW + 365 * DAY,
    }));
    expect((await paymentsFeed())[0]).toMatchObject({ accountId, plan: "studio", interval: "year", amountCents: 49000 });
  });

  it("records a payment on a workspace with no partner, but never reports it", async () => {
    await seedOrg("org-pp-plain");
    const res = await send(invoicePaid({ eventId: "evt_pp6", invoiceId: "in_pp6", orgId: "org-pp-plain" }));
    expect(res.status).toBe(200);

    const stored = await db().doc("payments/in_pp6").get();
    expect(stored.data()).toMatchObject({ orgId: "org-pp-plain", amountCents: 4900, attributed: false, rail: "card" });
    expect(await paymentsFeed()).toEqual([]);
    expect((await db().doc("orgs/org-pp-plain").get()).get("partner")).toBeUndefined();
  });

  it("an invoice that collected nothing, or not in USD, is not a payment", async () => {
    const accountId = await openAccount();
    expect((await send(invoicePaid({ eventId: "evt_pp7a", invoiceId: "in_pp7a", orgId: accountId, amountPaid: 0 }))).status).toBe(200);
    expect((await send(invoicePaid({ eventId: "evt_pp7b", invoiceId: "in_pp7b", orgId: accountId, currency: "eur" }))).status).toBe(200);
    expect((await db().collection("payments").get()).size).toBe(0);
    expect((await accountOf(accountId)).firstPaidAt).toBeNull();
  });
});

// ── Refunds and disputes ────────────────────────────────────────────────────

describe("refunds and lost disputes are appended to the payment", () => {
  async function paidAccount(): Promise<string> {
    const accountId = await openAccount();
    await send(invoicePaid({ eventId: "evt_rf_paid", invoiceId: "in_rf", orgId: accountId, paymentIntent: "pi_rf" }));
    return accountId;
  }

  it("a partial refund adds an entry and bumps the payment; the account keeps its paid period", async () => {
    const accountId = await paidAccount();
    const paid = (await paymentsFeed())[0];
    const account = await accountOf(accountId);

    expect((await send(chargeRefunded("evt_rf1", "pi_rf", 1000))).status).toBe(200);

    const refunded = (await paymentsFeed())[0];
    expect(refunded.refunds).toEqual([{ id: "ch_test-1000", amountCents: 1000, at: isoOf(NOW), reason: "refund" }]);
    expect(refunded.updatedAt > paid.updatedAt).toBe(true);
    expect(refunded.amountCents).toBe(4900); // what was collected never changes
    expect(await accountOf(accountId)).toEqual(account);
  });

  it("each further refund is its own entry for the difference; replays add nothing", async () => {
    await paidAccount();
    await send(chargeRefunded("evt_rf2a", "pi_rf", 1000));
    await send(chargeRefunded("evt_rf2a", "pi_rf", 1000)); // replay
    await send(chargeRefunded("evt_rf2b", "pi_rf", 2500)); // Stripe reports the running total

    expect((await paymentsFeed())[0].refunds).toEqual([
      { id: "ch_test-1000", amountCents: 1000, at: isoOf(NOW), reason: "refund" },
      { id: "ch_test-2500", amountCents: 1500, at: isoOf(NOW), reason: "refund" },
    ]);
  });

  it("a full refund ends the account's paid period now", async () => {
    const accountId = await paidAccount();
    await send(chargeRefunded("evt_rf3", "pi_rf", 4900));

    expect((await paymentsFeed())[0].refunds).toEqual([
      { id: "ch_test-4900", amountCents: 4900, at: isoOf(NOW), reason: "refund" },
    ]);
    const account = await accountOf(accountId);
    expect(account.canceledAt).not.toBeNull();
    expect(account.periodEnd).toBe(account.canceledAt);
    expect(new Date(account.periodEnd!).getTime()).toBeLessThan((NOW + DAY) * 1000);
    expect(account.firstPaidAt).toBe(isoOf(NOW)); // history stays
  });

  it("fully refunding an OLD invoice does not end the period a later payment bought", async () => {
    const accountId = await openAccount();
    await send(invoicePaid({ eventId: "evt_rf4a", invoiceId: "in_rf4a", orgId: accountId, paymentIntent: "pi_rf4a", paidAt: NOW - 30 * DAY, periodStart: NOW - 30 * DAY }));
    await send(invoicePaid({ eventId: "evt_rf4b", invoiceId: "in_rf4b", orgId: accountId, paymentIntent: "pi_rf4b" }));
    await send(chargeRefunded("evt_rf4c", "pi_rf4a", 4900, "ch_old"));

    const account = await accountOf(accountId);
    expect(account.canceledAt).toBeNull();
    expect(account.periodEnd).toBe(isoOf(NOW + 30 * DAY));
    expect((await paymentsFeed()).find((p) => p.paymentId === "in_rf4a")!.refunds).toHaveLength(1);
  });

  it("a lost dispute is a refund entry with reason dispute and ends the period; a won one is nothing", async () => {
    const accountId = await paidAccount();
    await send(disputeClosed("evt_rf5a", "pi_rf", "won"));
    expect((await paymentsFeed())[0].refunds).toEqual([]);

    await send(disputeClosed("evt_rf5b", "pi_rf", "lost"));
    await send(disputeClosed("evt_rf5b", "pi_rf", "lost")); // replay
    expect((await paymentsFeed())[0].refunds).toEqual([
      { id: "dp_test", amountCents: 4900, at: isoOf(NOW), reason: "dispute" },
    ]);
    expect((await accountOf(accountId)).canceledAt).not.toBeNull();
  });

  it("never reports more going back than came in (a refund, then the dispute is lost)", async () => {
    await paidAccount();
    await send(chargeRefunded("evt_rf6a", "pi_rf", 1000));
    await send(disputeClosed("evt_rf6b", "pi_rf", "lost", 4900));
    const { refunds } = (await paymentsFeed())[0];
    expect(refunds.map((r) => [r.reason, r.amountCents])).toEqual([["refund", 1000], ["dispute", 3900]]);
  });

  it("a refund on a workspace with no partner is recorded and stays unreported", async () => {
    await seedOrg("org-rf-plain");
    await send(invoicePaid({ eventId: "evt_rf7a", invoiceId: "in_rf7", orgId: "org-rf-plain", paymentIntent: "pi_rf7" }));
    expect((await send(chargeRefunded("evt_rf7b", "pi_rf7", 4900))).status).toBe(200);
    expect((await db().doc("payments/in_rf7").get()).get("refunds")).toHaveLength(1);
    expect(await paymentsFeed()).toEqual([]);
    expect((await db().doc("orgs/org-rf-plain").get()).get("partner")).toBeUndefined();
  });
});

// ── Subscription changes the feed reports ───────────────────────────────────

describe("subscription events and the account", () => {
  function subscriptionEvent(o: { eventId: string; type: string; orgId: string; priceId: string; interval?: string; status: string }): string {
    return JSON.stringify({
      id: o.eventId,
      object: "event",
      type: o.type,
      created: NOW,
      data: {
        object: {
          id: "sub_test",
          object: "subscription",
          status: o.status,
          metadata: { orgId: o.orgId },
          items: {
            data: [{
              id: "si_test",
              price: { id: o.priceId, ...(o.interval ? { recurring: { interval: o.interval } } : {}) },
              current_period_end: NOW + 365 * DAY,
            }],
          },
        },
      },
    });
  }

  it("stores the billing interval beside the period end, for any workspace", async () => {
    await seedOrg("org-sub-plain");
    await send(subscriptionEvent({
      eventId: "evt_sub1", type: "customer.subscription.updated", orgId: "org-sub-plain",
      priceId: FAKE_ENV.STRIPE_PRICE_STUDIO_ANNUAL, interval: "year", status: "active",
    }));
    const org = await db().doc("orgs/org-sub-plain").get();
    expect(org.get("billingInterval")).toBe("year");
    expect(org.get("currentPeriodEnd").toMillis()).toBe((NOW + 365 * DAY) * 1000);
    expect(org.get("partner")).toBeUndefined();
  });

  it("the subscription ending stamps canceledAt; the next payment clears it", async () => {
    const accountId = await openAccount();
    await send(invoicePaid({ eventId: "evt_sub2a", invoiceId: "in_sub2a", orgId: accountId }));
    const paid = await accountOf(accountId);

    await send(subscriptionEvent({
      eventId: "evt_sub2b", type: "customer.subscription.deleted", orgId: accountId,
      priceId: FAKE_ENV.STRIPE_PRICE_STUDIO_MONTHLY, status: "canceled",
    }));
    const canceled = await accountOf(accountId);
    expect(canceled.canceledAt).not.toBeNull();
    expect(canceled.updatedAt > paid.updatedAt).toBe(true);
    expect(canceled).toMatchObject({ plan: "studio", interval: "month", periodEnd: paid.periodEnd }); // paid through
    expect((await db().doc(`orgs/${accountId}`).get()).get("plan")).toBe("free"); // existing behaviour

    await send(invoicePaid({ eventId: "evt_sub2c", invoiceId: "in_sub2c", orgId: accountId, periodStart: NOW + 30 * DAY }));
    expect((await accountOf(accountId)).canceledAt).toBeNull();
  });

  it("a plan change on a paying account is reported; before the first payment the opened-for plan stays", async () => {
    const accountId = await openAccount(); // opened for agency
    const upgrade = (eventId: string, priceId: string) => subscriptionEvent({
      eventId, type: "customer.subscription.updated", orgId: accountId, priceId, status: "active",
    });

    await send(upgrade("evt_sub3a", FAKE_ENV.STRIPE_PRICE_STUDIO_MONTHLY));
    const unpaid = await accountOf(accountId);
    expect(unpaid.plan).toBe("agency");

    await send(invoicePaid({ eventId: "evt_sub3b", invoiceId: "in_sub3b", orgId: accountId }));
    expect((await accountOf(accountId)).plan).toBe("studio");
    await send(upgrade("evt_sub3c", FAKE_ENV.STRIPE_PRICE_AGENCY_MONTHLY));
    const upgraded = await accountOf(accountId);
    expect(upgraded.plan).toBe("agency");

    // A subscription event that changes nothing reported does not move the cursor.
    await send(upgrade("evt_sub3d", FAKE_ENV.STRIPE_PRICE_AGENCY_MONTHLY));
    expect((await accountOf(accountId)).updatedAt).toBe(upgraded.updatedAt);
  });
});

// ── GET /partner/payments ───────────────────────────────────────────────────

describe("GET /partner/payments (the feed)", () => {
  const at = (ms: number) => new Date(Date.UTC(2026, 0, 1) + ms);

  it("is ordered by updatedAt ascending, `since` is inclusive, and unattributed payments stay out", async () => {
    await seedPayment("in_f3", { updatedAt: at(3000) });
    await seedPayment("in_f1", { updatedAt: at(1000) });
    await seedPayment("in_f2", { updatedAt: at(2000) });
    await seedPayment("in_f_hidden", { updatedAt: at(2500), attributed: false });

    expect((await paymentsFeed()).map((p) => p.paymentId)).toEqual(["in_f1", "in_f2", "in_f3"]);
    expect((await paymentsFeed(at(2000).toISOString())).map((p) => p.paymentId)).toEqual(["in_f2", "in_f3"]);
    expect(await paymentsFeed(at(3001).toISOString())).toEqual([]);
  });

  it("caps a page at 500; asking again from the last updatedAt returns the rest", async () => {
    const id = (i: number) => `in_bulk_${String(i).padStart(3, "0")}`;
    await Promise.all(Array.from({ length: 502 }, (_, i) => seedPayment(id(i), { updatedAt: at(i) })));

    const page = await paymentsFeed();
    expect(page).toHaveLength(500);
    expect(page[0].paymentId).toBe("in_bulk_000");
    expect(page[499].paymentId).toBe("in_bulk_499");

    const rest = await paymentsFeed(page[499].updatedAt);
    expect(rest.map((p) => p.paymentId)).toEqual(["in_bulk_499", "in_bulk_500", "in_bulk_501"]);
  }, 60000);

  it("400s invalid on a `since` that is not a date", async () => {
    const res = await partnerGet("/payments?since=nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_since", code: "invalid" });
  });
});
