import { getFirestore } from "firebase-admin/firestore";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { ApiError } from "../helpers/apiErrors.js";
import { createCheckoutSession } from "../helpers/checkout.js";
import { BILLING_INTERVALS, appUrl, billingEnabled } from "../helpers/stripe.js";
import type { BillingInterval } from "../helpers/stripe.js";
import { PAID_PLANS } from "../plans.js";
import type { PaidPlanId } from "../plans.js";
import { attributedOrg } from "./accounts.js";

// A checkout link for a workspace the caller does not own: Pasdiu's normal
// Stripe Checkout (helpers/checkout.ts — same prices, one flat unit), landing
// back on Pasdiu's own pages. The partner sends the link to the customer.

/** The address a new Stripe customer gets: the owner's, or the one the owner invite went to. */
async function ownerEmail(org: DocumentSnapshot): Promise<string | undefined> {
  const ownerUid = org.get("ownerUid") as string | null;
  const inviteId = org.get("partner.ownerInviteId") as string | null;
  const source = ownerUid
    ? org.ref.collection("members").doc(ownerUid)
    : inviteId ? org.ref.collection("invites").doc(inviteId) : null;
  const email = (await source?.get())?.get("email") as unknown;
  return typeof email === "string" && email ? email : undefined;
}

export async function checkoutUrl(accountId: string, plan: string, interval: string): Promise<string> {
  if (!PAID_PLANS.includes(plan as PaidPlanId) || !BILLING_INTERVALS.includes(interval as BillingInterval)) {
    throw new ApiError(422, "unsupported_plan_or_interval");
  }
  const org = await attributedOrg(getFirestore(), accountId);
  // Deployed without APP_URL the return pages would be localhost (appUrl()'s dev fallback).
  if (!billingEnabled() || (process.env.K_SERVICE && !process.env.APP_URL)) {
    throw new ApiError(503, "billing_disabled");
  }

  const partnerId = org.get("attribution.partnerId") as string | null;
  const url = await createCheckoutSession({
    org,
    plan: plan as PaidPlanId,
    interval: interval as BillingInterval,
    customerEmail: await ownerEmail(org),
    origin: appUrl(),
    // The partner id rides along on the session and the subscription.
    metadata: partnerId ? { partnerId } : undefined,
  });
  if (!url) throw new ApiError(500, "no_checkout_url");
  return url;
}
