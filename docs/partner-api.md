# Partner API

A second Cloud Function, `partnerApi`, that lets the **MTM partner hub**
(`mtmcya-partners-app`) work with Pasdiu server to server: open a workspace for a
partner's customer, send a checkout link, and read the workspaces and payments
attributed to partners. No partner ever holds a Pasdiu credential, and the API
returns ids, the business name and billing only — never clients, projects or
any other workspace content.

The contract is the hub's: `mtmcya-partners-app/docs/partner-api-contract.md`
(§5 wire format, §6 module layout). This file documents Pasdiu's side and
Pasdiu's own choices. Change the wire shapes only together with the hub.

## The module

Everything lives in `firebase/functions/src/partners/`, the same layout the
sister products use:

| File | Holds |
|---|---|
| `index.ts` | The `partnerApi` function (invoker = the hub's runtime account only, region `us-east5`), re-exported from `src/index.ts` |
| `auth.ts` | The caller check (below) |
| `routes.ts` | The Express app and its routes: parse, call, answer in the `{ error, code }` envelope |
| `accounts.ts` | Opening an attributed workspace, the owner invite and its resend, the accounts feed, the mapping from an org doc to `ProductAccount`, the activation moment |
| `payments.ts` | The payment record (`payments` collection), refunds, the payments feed |
| `checkout.ts` | A checkout URL for a workspace the caller does not own |
| `hooks.ts` | **The only file the rest of Pasdiu imports**: what the product tells the module when something happens |

The wire shapes (`ProductAccount`, `ProductPayment`, the request bodies) are in
`shared/src/schemas/partnerApi.ts`, a copy of the hub's `shared/src/product-api.ts`.

Shared with the product rather than duplicated: `helpers/orgCreate.ts`
(workspace creation, also used by `POST /orgs`), `helpers/checkout.ts` (the
Stripe Checkout session, also used by `POST /billing/checkout`), and the invite
email pipeline (`helpers/inviteMail.ts`).

### Hooks (`hooks.ts`)

| Hook | Called from | Does |
|---|---|---|
| `linkSignupFields` | `POST /orgs`, only for the user's first workspace | Org-doc fields for a signup from a partner link (`{}` otherwise) |
| `ownerAccepted` | invite accept | Stamps `ownerAcceptedAt` |
| `renamed` | `PATCH /orgs/:orgId` | Bumps `updatedAt` (the feed reports the name) |
| `billingChanged` | Stripe webhook, inside `applyBillingUpdate`'s transaction | Reports a plan change on a paying account, or the subscription ending (`canceledAt`) |
| `activationSignal` | `onClientCreated`, `onProjectCreated`, `onInviteCreated` triggers | Stamps `activatedAt` once the moment is reached |
| `paymentCollected` | Stripe webhook, `invoice.paid` | Writes the payment; moves the account's paid period |
| `paymentRefunded` | Stripe webhook, `charge.refunded` / lost `charge.dispute.closed` | Appends a refund entry; a full refund of the current period's payment ends the paid period |

The first four return fields for the caller to write in its own batch or
transaction, so the product's write and the feed's bookkeeping commit together.
Every hook does nothing for a workspace with no attribution.

## Routes

Base: the function URL, e.g.
`https://us-east5-pasdiu-app.cloudfunctions.net/partnerApi`. Emulator:
`http://127.0.0.1:5201/demo-app/us-east5/partnerApi`.

| Call | Body | Answers |
|---|---|---|
| `POST /partner/accounts` | `{ plan, businessName, ownerName, ownerEmail, whatsapp, partnerId, managerId, source }` | 201 the `ProductAccount`; 409 `email_exists`; 422 `unsupported` (plan) |
| `POST /partner/accounts/:id/invite` | — | 204; 404; 409 `conflict` (owner already accepted, a link signup, or the invite has lapsed: `owner_invite_lapsed`) |
| `POST /partner/accounts/:id/checkout` | `{ plan, interval }` | 200 `{ url }`; 404; 422 `unsupported`; 503 `not_configured` (billing off) |
| `GET /partner/accounts?since=<iso>` | | 200 `{ accounts }` |
| `GET /partner/payments?since=<iso>` | | 200 `{ payments }` |
| `POST /partner/payments`, `POST /partner/payments/:id/confirm`, `…/reject` | | 422 `unsupported` — Pasdiu has no manual rail |

Feeds: `since` is inclusive (`updatedAt >= since`), rows are ordered by
`updatedAt` ascending, a page holds at most 500. Every non-2xx is
`{ error, code }` with the contract's codes (`invalid`, `unauthenticated`,
`forbidden`, `not_found`, `email_exists`, `conflict`, `unsupported`,
`not_configured`, `internal`); `error` is a finer machine-readable reason.

## Who may call it

Two locks:

1. **Cloud Run IAM.** The function is invoker = the hub's runtime account only: Google refuses any
   caller without `roles/run.invoker` before our code runs.
2. **The caller check** (`auth.ts`). The request must carry a Google-signed ID
   token whose audience is this function and whose (verified) email is on the
   allow-list.

| Variable | Value in production (`firebase/functions/.env`) |
|---|---|
| `PARTNER_API_AUDIENCE` | `https://us-east5-pasdiu-app.cloudfunctions.net/partnerApi` (comma-separate the `run.app` URL too if a caller ever dials it) |
| `PARTNER_API_CALLERS` | `856021254395-compute@developer.gserviceaccount.com` — the hub's runtime service account (comma-separated list) |

Neither is a secret. With either unset, a deployed function answers **503
`not_configured`** to everything: it fails closed. In the Functions emulator and
in the integration tests there is no IAM and no Google to mint a token, so the
check is skipped there — and only there: `FUNCTIONS_EMULATOR` marks the emulator, and on
Cloud Run (`K_SERVICE` without it) the check always runs.

> Since 2026-12-01 the function names the hub's runtime account as its only invoker in code, so every deploy writes the `roles/run.invoker` binding itself. With `invoker: 'private'` a `firebase deploy` reset the binding and the hub got 403 until it was granted again; the grant command below is now only for recovery.

Granting the hub the invoker role (recovery only: a deploy now writes it):

```bash
gcloud functions add-invoker-policy-binding partnerApi \
  --project pasdiu-app --region us-east5 \
  --member "serviceAccount:856021254395-compute@developer.gserviceaccount.com"
```

The function also needs the `STRIPE_SECRET_KEY` secret (it is bound to it, for
checkout links). The hub then sets `PASDIU_PARTNER_URL` to the function URL.

## Stripe webhook events

The payment record is written by the existing webhook (`POST /billing/webhook`
on the public `api` function). The Stripe endpoint must also send **`invoice.paid`,
`charge.refunded` and `charge.dispute.closed`** — add them to the endpoint's
event list in the Stripe dashboard, or no payment is ever recorded.

## What is stored

On the org doc of an attributed workspace (Admin SDK only; rules deny client
writes):

- `attribution` — `{ source, partnerId, managerId, partnerCode, campaign, attributedAt }`,
  written at creation and never again.
- `partner` — what only the feed needs: `plan` (opened for, then last paid
  for; null on an unpaid link signup), `ownerEmailHash` (sha256 hex of the
  trimmed, lowercased email), `ownerInviteId`, `ownerAcceptedAt`,
  `activatedAt`, `firstPaidAt`, `interval`, `periodEnd`, `canceledAt`,
  `lapsedAt` (only on a workspace whose owner invite lapsed; not on the wire),
  `updatedAt` (bumped on every change to a reported field; the feed's cursor).

On every org doc: `billingInterval` (`month` / `year`), written by the webhook
beside `currentPeriodEnd`. A partner-opened workspace has `ownerUid: null`
until its owner accepts.

`payments/{stripeInvoiceId}` — every collected payment, attributed or not:
`orgId`, `plan`, `interval`, `amountCents`, `feeCents` (0), `currency` (`USD`),
`rail` (`card`), `paidAt`, `periodEnd`, `refunds[] { id, amountCents, at,
reason }`, `attributed` (copied from the org when the payment is recorded),
`updatedAt`, and `stripePaymentIntentId` when the invoice payload carried it.
Functions-only: no match block in `firestore.rules`.

The owner invite is an ordinary `orgs/{orgId}/invites/{inviteId}` doc with
`role: 'admin'`, `owner: true`, `invitedBy: null`, written with the Admin SDK.
Rules forbid a client from creating an invite that carries `owner`.

## Pasdiu's choices

- **Plans.** Wire plan ids are Pasdiu's own: `studio`, `agency` (the same as
  the hub's catalog ids — no mapping). Intervals: `month`, `year`. The free
  tier is never reported. `ProductAccount.plan` is the plan paid for; before
  the first payment, the plan the partner opened the workspace for; for a link
  signup that has not paid, the entry paid plan, `studio`.
- **No trial.** A partner-opened workspace starts on the free plan like any
  signup.
- **"Email already exists" (409).** The address belongs to a member of any
  workspace (any role, client reviewers included), or a workspace is already
  waiting for it behind a pending owner invite that has not lapsed. An ordinary
  pending team invite does not count.
- **An owner invite lapses** (contract §3, hub decisions 72 and 89, register
  row F16) when nobody accepted it within 14 days of its `createdAt`. A resend
  renews the link's `expiresAt` but never the hold, and a lapsed invite cannot
  be resent (409 `owner_invite_lapsed`). From then on it no longer counts as
  "email already exists": another partner, or the owner alone, can start
  again. When an account is opened for that email again, in the same batch the
  old invite expires (it can no longer be accepted) and the old workspace's
  `partner` block gets `canceledAt` and `lapsedAt`, with `updatedAt` bumped,
  so the hub sees it as canceled. Until then a late acceptance is honoured
  (the contract allows it while no newer account exists). Nothing sweeps on a
  timer: a lapsed workspace whose email is never reused keeps its row unchanged,
  `ownerAcceptedAt: null` (the hub does not count it, decision 89). The owner
  signing up alone (`POST /orgs`) does not close the old invite.
  An account that has paid counts as accepted (decision 89) and never lapses: its invite keeps holding the email, a resend opens a new window, and it is never reported canceled by a lapse. An invite already closed (`lapsedAt`) is never closed again when the email is reused.
- **Owner invite.** Pasdiu's own invite email (owner copy, Spanish — the wire
  carries no locale and partner-opened workspaces come from field sales in
  Spanish-speaking markets), sent by the `onInviteCreated` trigger like every
  invite, linking to `/invite/:orgId/:inviteId`. The customer signs in or signs
  up with that address and accepts; they become the owner and admin. The invite
  lasts 14 days; a resend renews the link, not the hold (see the lapse above). Owner-invite emails share one daily
  sender cap (`OWNER_INVITE_SENDER`, 100 a day — `helpers/mailLimits.ts`), and a
  resend inside the 10-minute cooldown answers 204 without a second email.
  `ownerName` and `whatsapp` are accepted and not stored.
- **Activation moment** (`activatedAt`, stamped once). The one
  `BUSINESS_MODEL.md` §7.2 names: the workspace has at least one client, one
  project, and one invite to another person. The business model's metric adds
  "in week 1"; the stamp does not — compare it with `createdAt`.
- **Link signups.** A workspace created with `signupSource` starting `p-` gets
  an attribution with `source: 'link'` and `partnerCode` = the rest
  (`?src=p-maria` → `maria`; codes are lowercased). `campaign` is always null:
  `?c=` is not captured. New customers only (hub decision 88): the server
  credits a link only on the creating user's **first** workspace — a user who
  is already a member of any workspace (any role) gets the `signupSource`
  recorded and no attribution. Two simultaneous first `POST /orgs` from one
  brand-new user are not serialised; both could be credited.
- **The sticky link** (`app/src/lib/signupSource.ts`, hub decision 88). The
  app keeps `?src=` in localStorage as `{ value, at }` for 90 days. A partner
  code (`p-…`) replaces a kept non-partner value; within the 90 days the first
  partner code wins and a non-partner value never replaces it; otherwise the
  first value wins. An expired value reads as none and is cleared. A value
  stored by an older build (a bare string) is of unknown age and is dropped.
  The value is cleared once `POST /orgs` succeeds.
  Workspaces created with a `p-` source before this module shipped carry no
  blocks and are not reported; backfill them if any exist.
- **Payments** come from this feed, written by the Stripe webhook. A payment
  appears once collected (`invoice.paid` with an amount above zero, in USD).
  The account's `periodEnd` moves with collected payments (the end of the
  period the invoice covers), not with Stripe's renewal clock.
- **Refunds and disputes.** Each `charge.refunded` adds an entry for the part
  not yet recorded; a lost dispute adds one with reason `dispute`. When the
  payment that bought the current period is refunded in full, the account's
  `periodEnd` and `canceledAt` become that moment. This is reporting only: the
  workspace's plan and Stripe subscription are untouched, as before.
  `canceledAt` is also set when the subscription ends, and cleared by the next
  collected payment.
- **No manual rail.** Card only; the three manual-payment routes answer 422.
- **Checkout** is Pasdiu's normal Stripe Checkout (same prices, one flat unit),
  returning to `APP_URL/settings?billing=success|cancelled`. The session and
  the subscription carry `orgId`, `plan`, `interval` and `partnerId` as
  metadata.

## Tests

`firebase/functions/test/partners.test.ts` (accounts, owner invite and its
lapse, feed, first-workspace link signups, activation, checkout gates, manual
rail), `partners-auth.test.ts` (the caller
check: 401 / 403 / 503, with an injected token verifier) and
`partners-payments.test.ts` (webhook payment and refund recording, the payments
feed). Rules: `firebase/rules-test/firestore.rules.test.mjs`. The sticky link:
`app/src/lib/signupSource.test.ts` (`npm test` in `app/`, unit tier, Node). Not testable
offline, as for the rest of billing: the Checkout session itself, and a refund
whose payment has no stored PaymentIntent (the webhook then asks Stripe which
invoice the intent paid).
