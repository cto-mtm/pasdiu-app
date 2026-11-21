# Pasdiu

A local-first web app scaffold that runs in the browser today and ships as an iOS/Android app via Capacitor with zero restructuring.

## What's in the box

- **`shared/`** — Monorepo shared package (`@pasdiu/shared`) holding domain models, plan constants, and Zod validation schemas.
- **`app/`** — Vue 3 + Vite + TypeScript SPA, wrapped by Capacitor for iOS/Android.
- **`firebase/`** — Firebase Hosting config + Cloud Functions API (inlined via `esbuild`), plus Emulator Suite scripts for full offline local dev.
- **Animation system** — page/hero/shared-element transitions built on the native View Transitions API (no animation library). See `docs/animations.md`.
- **vue-i18n** — wired in from day one, `en` (source of truth) + `es` (fallback), type-safe key parity. See `docs/i18n.md`.

## Quick start — fully local, no Firebase account

The emulators run under the `demo-app` project id. Any id prefixed `demo-` makes the Emulator Suite run **fully offline** — it never reaches real Firebase resources and needs no `firebase login`. So this works on a fresh machine with the `REPLACE_ME` `.firebaserc` untouched.

```bash
# 0. one-time: global CLI
npm i -g firebase-tools

# 1. install + build the shared package and functions
npm install
npm run build:shared
npm run build:functions

# 2. start the emulated backend (Auth :9099, Functions :5001, Firestore :8080)
cd firebase && npm run emulators

# 3. in a THIRD terminal (leave emulators running): seed demo data
cd firebase && npm run seed

# 4. in a SECOND terminal: run the web app (already pointed at the emulators)
cd app && cp .env.example .env && npm run dev
```

Open `http://localhost:5173` and sign in. The seed script creates **two demo
workspaces (orgs)** — *Pasdiu Studio* and *Northlight Post* — and demo
accounts (password `pasdiu123`), each landing on its role's experience:

| Email | Role | Lands on |
| --- | --- | --- |
| `admin@pasdiu.test` | Admin (Pasdiu Studio) | Dashboard (clients, boards, ledger) |
| `pm@pasdiu.test` | Project Manager (Pasdiu Studio) | Dashboard |
| `editor@pasdiu.test` | Editor / contractor — member of **both** workspaces | Focus Slate (assigned tasks) |
| `client@pasdiu.test` | Client (Pasdiu Studio) | Portal (review & approve) |
| `north@pasdiu.test` | Admin (Northlight Post) | Dashboard |

`editor@pasdiu.test` belongs to BOTH workspaces (contractor in each) — use it
to demo the org switcher and multi-org membership.

Invites work in *Pasdiu Studio* (seeded on the paid **Studio** plan, so it has
seat room); *Northlight Post* is deliberately at its Free-plan seat limit to
demo the seat gate + upsell.

The default seed is the `aurora-studio` **demo profile**. Three more profiles
model other kinds of studio — `wedding-films`, `podcast-network`, and
`social-agency` — each a self-contained workspace with its own crew, clients,
pipeline, packages and history. Seed one with `npm run seed -- --profile
<name>`, or `--all` to seed every profile at once. See
[`docs/demo-profiles.md`](docs/demo-profiles.md) for the profiles, the manifest
each returns, and how to call `seedDemoProfile()` from outside the repo.

The login screen has one-click buttons for each. The Settings page runs the
Cloud Function `/health` check to prove the app→function path.

### Sign-in options

- **Email + password** with a **forgot-password** flow (reset link via email).
- **Google sign-in** — in local dev the Auth emulator shows a fake account
  picker, no real Google account needed. In production, enable the Google
  provider in Firebase Console → Authentication → Sign-in method.
- **Self-serve workspaces + invites**: signing up (email/password or Google)
  with no workspace lands on `/welcome` to create one; joining an existing
  workspace happens via invite links (`/invite/:orgId/:inviteId`) that managers
  create from the Team page. One account can belong to many workspaces (the
  sidebar shows an org switcher).
- **Email verification is enforced**: unverified accounts get a verification
  link and are signed out until they confirm. Seeded demo users are
  pre-verified. In local dev the emulator doesn't send real mail — password
  reset and verification links are printed in the **emulator terminal log**
  (and visible in the Emulator Suite UI at `http://localhost:4000/auth`).
- Native (Capacitor) builds: `signInWithPopup` is web-only; wire
  `@capacitor-firebase/authentication` before shipping Google sign-in on
  iOS/Android.

## What the app does

- **Deep nesting**: Client → Project → Sub-Group → Task, with breadcrumbs and a persistent omni-search (managers) over clients/projects/tasks.
- **Boards**: each project toggles between a Kanban view (columns by status) and a linear List view (grouped by sub-group), with a tactile check-off micro-animation.
- **Iteration Room** (`/tasks/:id`): split-screen media pane + a version timeline (v1/v2/v3) with threaded feedback notes; clients can approve.
- **Project Brief Drawer**: a slide-over holding brand guidelines, SOPs, and links, reachable from any board or task.
- **Export Ledger**: completed work with contractor + timestamps and one-click CSV export.
- **Role-based landing**: the router reads the signed-in user's Firestore role and routes to the Dashboard, Slate, or Portal accordingly.

Data lives in Firestore (Pinia holds the reactive client-side state); auth is
Firebase Auth. Both run in the emulators locally. Firestore rules are in
`firebase/firestore.rules`.

### Daily workflow (two terminals)

- Terminal A — `firebase/functions/`: `npm run build:watch` (esbuild re-bundles on save).
- Terminal B — `firebase/`: `npm run emulators:watch` (hot-reloads functions when `lib/` changes).
- Terminal C — `app/`: `npm run dev`.

`npm run emulators:all` (in `firebase/`) additionally serves the built app from `firebase/app/` on :5000 for a production-like smoke test; day-to-day dev uses Vite on :5173.

## How to add a hero (shared-element) transition

Full recipe in `docs/animations.md`. In short:

1. On the **source** element (e.g. a card block), set `:style="{ viewTransitionName: 'item-' + item.id }"`.
2. On the **target** element on the next page, set the **same** name.
3. Navigate through the router — the View Transitions wrapper snapshots both pages and the browser morphs the matched element automatically.

Names must be unique per page at any moment — always derive them from the item id, never a static string in a `v-for`. The reference implementation is the `DashboardPage` client card → `ClientDetailPage` header (`client-title-<id>`).

## How to add a translated string / a new locale

See `docs/i18n.md`. Every user-facing string is a key in a per-feature module under `src/i18n/locales/**`. Add the key to **both** `en` and `es` in the same edit — `es: typeof en` makes a divergence a compile error. Use `t()` from `useI18n()` in components; never a hardcoded string.

## How to add an API endpoint

1. Add a route branch in `firebase/functions/src/api.ts`. If the route takes a
   body, validate it with a Zod schema from `@pasdiu/shared` (e.g. `shared/src/schemas/`)
   and parse the body before trusting it.
2. Call it from the app via `apiFetch('/your-route', ...)` in `src/lib/api.ts`.

It's testable immediately against the emulator — no deploy needed.

It's testable immediately against the emulator — no deploy needed.

## Billing (Stripe)

Billing is optional and OFF by default — with no Stripe env vars the API
reports `enabled: false` from `GET /billing/config` and the billing routes
return 503. To develop against Stripe **test mode**:

1. In the Stripe Dashboard (test mode) create two products — **Studio** and
   **Agency** — each with a **monthly** and an **annual** per-seat (licensed)
   recurring price. Suggested amounts: Studio $12/mo or $120/yr per seat;
   Agency $25/mo or $252/yr per seat (the UI displays $10 and $21 per-seat/mo
   for annual). Two products, four prices — *not* one product per interval.
2. Give each price its **lookup key** — `studio_monthly`, `studio_annual`,
   `agency_monthly`, `agency_annual`. This is how the API finds prices, and it
   is the only mapping that survives renaming a product or replacing a price:

   ```bash
   cd firebase/functions && STRIPE_SECRET_KEY=sk_test_… node stripe-setup.mjs
   ```

   Run with no flags it just reports what the API resolves (and flags archived
   or ambiguous prices); add `--apply studio_monthly=price_… …` to assign the
   keys. Do it once per account — test and live catalogs are separate. With no
   lookup key the API falls back to guessing from the product name, which is
   ambiguous as soon as a plan+interval has more than one live price.
3. `cp firebase/functions/.env.example firebase/functions/.env` and fill in
   `STRIPE_SECRET_KEY`. firebase-functions v2 loads `functions/.env`
   automatically — restart the emulators after editing it. The four
   `STRIPE_PRICE_*` vars are optional: set one only to pin a slot to a
   specific price id, overriding the lookup key.
4. Forward webhooks to the emulated function with the Stripe CLI:

   ```bash
   stripe listen --forward-to http://localhost:5001/demo-app/us-central1/api/billing/webhook
   ```

   Copy the `whsec_…` it prints into `STRIPE_WEBHOOK_SECRET` in
   `functions/.env` (and restart the emulators once more).
5. Upgrade flow: `POST /billing/checkout` (manager-only) returns a Checkout
   URL; paying with a test card (`4242 4242 4242 4242`) fires
   `checkout.session.completed`, and the webhook writes the org's billing
   block (`plan`, limits, `subscriptionStatus`, `currentPeriodEnd`).
   `POST /billing/portal` opens the Stripe customer portal (invoices,
   payment method, cancel). Webhook replays are idempotent via
   `billingEvents/{eventId}` marker docs (functions-only collection).

In production put `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` in Secret
Manager, assign the same four lookup keys in the **live** catalog, set
`APP_URL`, and point a Stripe webhook endpoint at
`https://us-central1-<project>.cloudfunctions.net/api/billing/webhook`,
subscribed to `checkout.session.completed`, `customer.subscription.updated`,
`customer.subscription.deleted`, `invoice.payment_failed`, `invoice.paid`,
`charge.refunded` and `charge.dispute.closed` (the last three feed the
`payments` record — `docs/partner-api.md`).

Checkout returns **503 `price_unavailable`** when a plan+interval resolves to
no price — an unassigned lookup key, or a price whose product was archived.
`node stripe-setup.mjs` against that account's key says which slot is empty.

### Usage reconciliation

The entitlement gates read the `orgs/{orgId}/usage/current` counters, whose
client-written increments aren't value-validated by rules — so drift is
possible and reconciliation is the healer. In production the scheduled
`reconcileUsage` function recounts every org nightly (aggregate `count()`
queries, no document reads) and corrects `seats`/`activeClients`/`activeTasks`.
The emulator never fires schedules: in dev (and as a support tool) run the
same logic on demand with `POST /orgs/:orgId/reconcile` (manager-only), which
returns `{ orgId, healed, before, after }`.

## Invite emails

All transactional email goes through **mtmcya-mailer**, the shared MTM mail
service — read [`docs/mtmcya-mailer.md`](docs/mtmcya-mailer.md) before
writing any email code. The only client is `sendMail()` in
`firebase/functions/src/helpers/mail.ts` (one HTTPS POST with the runtime
service account's Google ID token; no SMTP, no keys, no `mail` collection).

1. A manager creates an invite from the Team page (a rules-gated Firestore
   write that records the inviter's UI locale).
2. The `onInviteCreated` function renders a localized (en/es) email and sends
   it with idempotency key `invite-{orgId}-{inviteId}` (retriggers are
   deduplicated by the mailer), `replyTo` the inviting manager. `APP_URL`
   (functions `.env`) drives the invite link's host.
3. Resend (`POST /orgs/:orgId/invites/:inviteId/resend`) sends again under a
   fresh `…-resend-{timestamp}` key.
4. **Limits** (`functions/src/helpers/mailLimits.ts`): invites are the one
   path where users choose the recipient, so each send reserves a slot first
   — 50 invite emails per workspace and 100 per sender per UTC day, and a
   10-minute cooldown before an invite can be re-emailed. Over a limit, the
   trigger skips the email and flags the invite `emailSkipped: 'daily_limit'`
   (its row shows "Email not sent" — copy the link; a successful resend clears
   it), and resend answers `429 invite_email_limit` / `resend_cooldown`. A
   send the mailer refuses or fails restores the previous `lastEmailedAt` (no
   cooldown for mail that never went out) and flags `emailSkipped:
   'send_failed'`; its counter slot stays spent. Counters live in the
   functions-only `mailQuota` collection, cleaned up by a TTL policy on
   `expireAt` (`firestore.indexes.json`).

**Prod setup**: `MAILER_URL` in `firebase/functions/.env`. Access is granted
outside this repo (pasdiu-app is onboarded as `no-reply@pasdiu.com`,
1000/day); a `403` means onboarding, not code.

**Dev**: no mail is ever sent — `sendMail()` skips (and logs) when
`MAILER_URL` is unset or under the functions emulator. Tests mock `sendMail`
and assert on its input (`functions/test/mail.test.ts`).

## Going native

```bash
cd app
npm run build
npx cap add ios && npx cap add android   # one-time
# drop icon.png (1024²) + splash.png (2732²) into app/assets/, then:
npm run cap:assets
npx cap sync
npx cap open ios      # or: npx cap open android
```

The API CORS allow-list already includes the Capacitor origins (`capacitor://localhost`, `http://localhost`), and the Android hardware/gesture back button is already handled in `src/lib/native.ts`.

Store releases (Play internal testing / TestFlight via `deploy:android` / `deploy:ios`) are planned in [`docs/mobile-release-plan.md`](docs/mobile-release-plan.md) — read it before running `cap add`, because the plan commits the native projects.

## Deploy

1. Set the real project id in `.firebaserc`.
2. Set `VITE_API_URL` for prod in `app/.env.production` (e.g. `https://us-east5-pasdiu-app.cloudfunctions.net/api`) — Vite loads `.env.production` on a prod build. If it's missing, the build falls back to the `PROD_FALLBACK` constant in `app/src/lib/api.ts` (now the real project URL), and `npm run deploy` warns before shipping.
3. Run `npm run deploy` — the one true deploy path: pre-deploy test gate → build (shared + app + functions) → stage `dist/` into `firebase/app/` → `firebase deploy` → append `deploys/LEDGER.md`. Use `npm run deploy:hosting` / `deploy:functions` to target one, and `node scripts/deploy.mjs --skip-tests` for an emergency redeploy.

## Security rules & testing

Rules live in `firebase/firestore.rules` (role-based, with client-scoping). Because
Firestore rejects a whole query that *could* return unreadable docs, client-role
screens use filtered queries (`where('clientId','==', …)`); managers/contractors
have resource-independent reads.

Test them the documented way — `@firebase/rules-unit-testing` against the emulator:

```bash
cd firebase && npm run test:rules
```

Note on deletes: Firestore has no cascade — deleting a document does not delete
its subcollections. The app deletes a task's `versions`/`notes` subcollection
docs manually before the task doc (see `deleteTaskDeep` in
`app/src/stores/data/deletes.ts`), per
the [Firebase delete-data guidance](https://firebase.google.com/docs/firestore/manage-data/delete-data).
For very large trees, prefer a trusted-server Cloud Function with the Admin SDK's
`recursiveDelete()`.

## Keeping dependencies fresh

Versions in `package.json` are pinned to the dates this boilerplate was
generated. They're intentionally NOT auto-updated on install — the goal is
that `npm install && npm run dev` always works on day one.

Recommended workflow when starting a new project from this scaffold:

1. `npm install` in both `app/` and `firebase/functions/` and confirm
   `npm run dev` boots cleanly.
2. Commit the scaffold as your baseline (`git commit -m "initial scaffold"`).
3. Run `npm outdated` in each folder to see drift, and `npm audit` for
   security issues.
4. Upgrade deliberately — one major version at a time, testing between each.
   Watch especially for breaking changes in Vite, Capacitor, Tailwind,
   and Firebase Functions (these have all shipped breaking majors in
   the past).
5. After upgrading, re-run `npm run dev`, click through the hero transition
   and the health check in Settings before committing.

Avoid running `npm update` blindly — it will pull breaking majors without
warning and you'll lose the "clean baseline" property.
