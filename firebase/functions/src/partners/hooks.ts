// The ONLY file the rest of Pasdiu imports from the partners module (besides the
// `partnerApi` function re-exported by src/index.ts): what the product tells
// the module when something happens. Every hook does nothing for a workspace
// with no attribution, so callers never need to ask.
//
//   linkSignupFields  POST /orgs — a self-serve signup, maybe from a partner link
//   ownerAccepted     invite accept — the owner invite was accepted
//   renamed           PATCH /orgs/:orgId — the business name changed
//   billingChanged    Stripe webhook — the subscription changed plan or ended
//   activationSignal  triggers — a client, project or invite was created
//   paymentCollected  Stripe webhook — an invoice was paid
//   paymentRefunded   Stripe webhook — a refund or a lost dispute
//
// The first four return org-doc fields for the caller to write in its own
// batch or transaction (so the product's write and the feed's bookkeeping
// commit together); the rest do their own writes. See docs/partner-api.md.
export { activationSignal, billingChanged, linkSignupFields, ownerAccepted, renamed } from "./accounts.js";
export { paymentCollected, paymentRefunded } from "./payments.js";
export type { PaymentReversal } from "./payments.js";
