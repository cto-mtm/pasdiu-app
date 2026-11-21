import type { DocumentSnapshot } from "firebase-admin/firestore";
import { ApiError } from "./apiErrors.js";
import { getStripe, priceIdFor } from "./stripe.js";
import type { BillingInterval } from "./stripe.js";
import type { PaidPlanId } from "../plans.js";

// Stripe Checkout session creation, shared by its two callers: POST
// /billing/checkout (a workspace manager upgrading) and the partner API (a
// payment link for a workspace the caller does not own). Same prices, same
// quantity rule, same return pages for both.

export interface CheckoutSessionInput {
  org: DocumentSnapshot;
  plan: PaidPlanId;
  interval: BillingInterval;
  /** Email for a Stripe customer created here (the org has none yet). */
  customerEmail?: string;
  /** Web-app origin Stripe sends the browser back to. */
  origin: string;
  /** Extra Stripe metadata, on the session and on the subscription. */
  metadata?: Record<string, string>;
}

/** Create the session and return its Stripe-hosted URL. Callers check billingEnabled() first. */
export async function createCheckoutSession({
  org,
  plan,
  interval,
  customerEmail,
  origin,
  metadata: extra,
}: CheckoutSessionInput): Promise<string | null> {
  // Resolve the price BEFORE touching Stripe customers: an unresolved slot
  // used to reach Checkout as `price: ""` and surface as an opaque Stripe
  // error, after having already created a customer for a doomed session.
  const priceId = await priceIdFor(plan, interval);
  if (!priceId) throw new ApiError(503, "price_unavailable");

  const orgId = org.id;
  const stripe = getStripe();
  let customerId = org.get("stripeCustomerId");
  if (typeof customerId !== "string" || !customerId) {
    const customer = await stripe.customers.create({
      name: org.get("name"),
      ...(customerEmail ? { email: customerEmail } : {}),
      metadata: { orgId },
    });
    customerId = customer.id;
    await org.ref.update({ stripeCustomerId: customerId });
  }

  // The subscription carries the org id, plan and interval, so every renewal
  // invoice can be traced to its workspace without a lookup.
  const metadata = { ...extra, orgId, plan, interval };

  // Flat per-workspace pricing (BUSINESS_MODEL §2): always exactly one unit
  // of the plan. Seats are a cap enforced on invite accept, never a billed
  // quantity — sending the seat count would multiply the flat price by the
  // size of the team, which is the entire thing this model removes.
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: { metadata },
    metadata,
    success_url: `${origin}/settings?billing=success`,
    cancel_url: `${origin}/settings?billing=cancelled`,
  });
  return session.url;
}
