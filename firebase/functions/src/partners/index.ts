import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { createPartnerApp } from "./routes.js";

// The partner API (docs/partner-api.md): lets the MTM partner hub open
// workspaces for customers, send checkout links, and read attributed accounts
// and payments. A function of its own, apart from the public `api`, because
// its lock is Cloud Run IAM: only principals granted roles/run.invoker reach
// it at all (auth.ts then checks which one it is).

// Checkout links need the Stripe key; the webhook secret stays with `api`.
const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");

export const partnerApi = onRequest(
  {
    region: "us-east5",
    // The hub's runtime account, the same one PARTNER_API_CALLERS lists: change both
    // together. A deploy writes the IAM binding from this list.
    invoker: ["856021254395-compute@developer.gserviceaccount.com"],
    maxInstances: 5,
    secrets: [stripeSecretKey],
  },
  createPartnerApp()
);
