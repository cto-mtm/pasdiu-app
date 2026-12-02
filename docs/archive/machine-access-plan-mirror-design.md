# Machine access — API keys, the marketing mirror, MCP, rigs

Status: **plan, nothing built.** Written 2026-11-18, then revised the same day
after an independent review against both codebases (the review's corrections
are folded in; what it could not verify is listed at the end). Revised again
2026-12-02 after a second review: the partner API now exists (fact 17, D6),
the phase 3 sync is driven by an outbox, and phase 4's approval work is
restated. Spans `pasdiu-app` and `mtmcya-marketing`.

## Goal

Let software take part in a Pasdiu workspace the way people do:

1. **mtmcya-marketing** mirrors its weekly posts into Pasdiu as deliverables,
   and later takes review decisions back.
2. **An AI agent** (Claude Code or similar, set up by a customer) reads and
   drives a workspace through an MCP server.
3. **A render rig** (a machine that makes video) picks up stage tasks and hands
   back a link, like a human editor does.

One idea carries all three: **a machine is a member of the workspace.** An API
key belongs to a *service member* with a normal role.

Only goal 1 has a real consumer today. Goals 2 and 3 are bets Luis wants to
make; they are sequenced after the mirror has been used for real, and the
deliverables README's "do not build until someone asks" list still applies to
them.

## Facts this plan is built on (checked against the code 2026-11-18)

**Pasdiu**

1. Routes authenticate a Firebase ID token with a verified email
   (`helpers/auth.ts`) and authorize by reading `orgs/{orgId}/members/{uid}`.
   Four routers share the `/orgs` mount and each calls
   `router.use(requireAuth)` (`api.ts:65-68`), so auth already runs several
   times per request and a path-less `router.use` cannot see `:orgId`.
   Precedent for a token credential: `calendarFeeds/{token}`
   (`routes/calendar.ts`), a functions-only collection with no rules block.
2. **Most day-to-day writes never touch the API.** Task status, delivery
   notes, versions and notes are client-SDK writes authorized by
   `firestore.rules`. A machine cannot use the client SDK, so those operations
   need new server routes.
3. Pasdiu stores links, not media: `Version.mediaUrl` is one string;
   `onVersionWrite` restamps `Deliverable.latestVersionUrl`.
4. `POST …/approve` sets the deliverable `delivered` and the current stage
   task `approved`, whatever stage that is, **with no status guard**: it will
   re-approve a delivered or canceled deliverable and overwrite `approvedBy`.
   It does not decrement `activeDeliverables` (the nightly reconcile heals it).
5. Request-changes is client-role only (`client_only`). Manager approval needs
   a note. **In the app, the manager approve button only appears once every
   stage is complete** (`canMarkDelivered` in `DeliverableDetailPage.vue`);
   there is no manager request-changes route or UI. **Manager bulk approve
   exists in the API** (`POST …/deliverables/bulk-approve`,
   `routes/approval.ts`: up to 50 ids, one note for the batch) but only the
   client portal calls it; there is no manager UI. It has the same missing
   status guard as `approve` and is not transactional (deliverable and task
   are separate writes per item).
6. The batch endpoint (`routes/deliverables.ts`) takes `names[]`, is **not
   idempotent**, writes in 400-op chunks that are not atomic together, creates
   a new sub-group outside the batch on every call that passes
   `subGroupName`, and **never checks that `projectId` / `subGroupId` belong
   to `:orgId`** (it also copies the foreign project's `clientId` and the
   foreign sub-group's name onto the new deliverables). Stage tasks skip
   `activeTasks` at create time, but the nightly reconcile counts every task
   doc (`helpers/reconcile.ts:55`), so they count against `taskLimit` from
   the next day **and keep counting after the deliverable is delivered**. The
   batch route itself checks only `deliverableLimit`, so a full task counter
   blocks hand-made tasks, not batch creates.
7. The current stage is derived, never stored; `stageSummary` is a
   trigger-maintained cache.
8. One pipeline per org, snapshotted onto each deliverable.
9. `Deliverable.meta` is a whole array that people edit from the app, so it is
   not a safe place for a machine to keep its own data.
10. `docs/deliverables/phase-5-capacity-ai.md` says "the model never writes to
    Firestore". The MCP section departs from that on purpose.

**Marketing**

11. `approvePost` / `rejectPost` (`helpers/lifecycle.ts`) have **no status
    guard**. Callers apply `canApprove` / `canReject` first. Calling
    `approvePost` on a posted post sets it back to `approved` and it publishes
    again.
12. **There is no stored "media group".** The digest groups posts at email
    time by media URL (`sameMediaKey`, `helpers/mail.ts:96-99`); a post with
    no media is its own group. The digest also offers per-channel approval, so
    one group can be approved on one channel and pending on another.
13. The plan cursor is per campaign × platform, a run covers a rolling seven
    days from the run clock, and `generateBrand` retries up to 8 times filling
    only missing slots. So "campaign + slug + week" is not a stable key.
14. A post's approval link and its private-media preview share one secret,
    `approvalToken`. Only motion renders are private.
15. `posted` / `failed` are written by `publish.ts`; slot expiry is
    `expirePost` in `lifecycle.ts`, called from `publish.ts`. The `posts` CLI
    also changes post state, from a laptop. **Every post write, from all of
    them, goes through three functions in `helpers/db.ts`**: `savePost`,
    `patchPost`, `deletePostDoc` (the CLI bundles the same file).
16. Marketing's CLAUDE.md: "approval is auth-by-token: don't add a login" and
    "every post is reviewed; never loosen for Dirumed".

**Added by the 2026-12-02 review**

17. Pasdiu already has a second, private function: `partnerApi`
    (`partners/`, `docs/partner-api.md`), its own Express app with its own
    tests. Its callers authenticate with a Google ID token checked twice
    (Cloud Run IAM invoker, then audience + caller allow-list in
    `partners/auth.ts`), so no secret is stored on either side. This is the
    working template for a separate machine-facing app, and an alternative to
    API keys for an MTM-internal caller (D6).
18. Marketing media is content-addressed (`helpers/storage.ts`: the path is a
    hash of everything that affects the bytes). An expired item that nobody
    edited re-renders to **the same url**; so does a rejected item whose fix
    changed only the caption.
19. Post statuses are `pending_approval | approved | rejected | posted |
    failed | expired`. `deletePost` removes the doc, so nothing stored on a
    post survives its deletion. Marketing's `firestore.rules` is deny-all.

## Decisions needed from Luis

| # | Decision | Recommendation | Needed by |
|---|---|---|---|
| D1 | Do service members use paid seats? | No seats; cap the count per plan | Phase 1 |
| D2 | Which roles may a service member hold? | `pm` and `contractor` only | Phase 1 |
| D3 | Is the API a paid feature? | Ungated while only the MTM org uses it; decide before any customer gets a key | Phase 5 |
| D4 | After the one-way mirror has run a few weeks: is reviewing in Pasdiu better than the email digest? | This is the stop-and-look. If no, stop after phase 3 | Phase 4 |
| D5 | Does a Pasdiu approval count as the real approval? | Yes, except Dirumed (email only, enforced in code) | Phase 4 |
| D6 | Does the mirror authenticate with an API key, or the way the partner hub does (Google ID token + IAM, fact 17)? | Luis's call, see below | Phase 1 |
| D7 | Should `approve` stop delivering a deliverable when the approved stage is not the last one? This changes the client portal for every org, not only manager review | Yes, but as its own change with its own tests | Phase 4 |

**D6 in full.** With an API key (the plan as written), phase 1 is built in
full before the mirror exists, and MTM uses its own key system from day one.
With the partner-hub pattern, the mirror needs only a keyless service member
doc (so notes and task changes have an author) and the `machine` app; keys,
scopes, rate limiting and the Integrations UI move to just before phase 5,
after the stop-and-look has said whether any of this is worth it. The second
is less work before D4; the first tests the customer-facing key path sooner.
The phases below are written for API keys; if D6 goes the other way, phase 1
splits into "service member doc + roster split" (now) and "keys" (before
phase 5).

## Order and size

| Phase | What | Repo | Size |
|---|---|---|---|
| 0 | Try the review by hand | — | S |
| 1 | Service members + API keys | pasdiu | L |
| 2 | Mirror API (the minimum the mirror needs) | pasdiu | M |
| 3 | One-way mirror, marketing → Pasdiu | marketing | M–L |
| — | **Stop and look (D4)** | | |
| 4 | Return path: review in Pasdiu | both | L |
| 5 | MCP server | pasdiu | M |
| 6 | Parked until asked: webhooks, multiple pipelines + blog, rigs | both | — |

---

## Phase 0 — Try the review by hand

Before any code: seed a week of real posts into the MTM org by hand (the
wizard is enough) with preview links as versions, and review them as a manager.
This costs an hour and tests the premise. Fact 5 says the manager review
experience has gaps; find out how much they matter before building four
phases behind it.

**Expect to fix things on the way (Luis, 2026-11-20).** Pasdiu has had little
real-world use, and both codebases may need improving as this proceeds. So in
every phase: before building on an existing route, rule or trigger, run its
tests and exercise it once against the emulators; treat "the code does X
today" in the facts above as a description, not as proof X is intended; and
when something turns out broken, fix it in its own change with its own test,
before the feature that depends on it. Bugs found go in "Existing issues"
below so they are not lost.

## Phase 1 — Service members and API keys

**A separate function for machines.** Add a third HTTP function, `machine`
(after `api` and `partnerApi`), with its own Express app, its own
`maxInstances`, and only the routes machines may call. Build it the way
`partners/` is built (fact 17): an app factory the tests can mount, and the
rest of the code reaching it through one module. The existing `api` function never accepts API keys. This makes
"service callers are default-deny" true by construction, keeps agent and rig
traffic from starving the web app, and avoids rewiring `requireAuth` across the
four existing routers. Shared behaviour moves into plain handler functions
that take a *principal* (`{ memberId, orgId, role, scope }`) and are called
from both apps.

**Model**

- Service member: `orgs/{orgId}/members/svc_<random>` with `kind: 'service'`,
  `role`, `displayName`, `createdBy`, `createdAt`, `disabledAt`. No Firebase
  Auth user. Human docs have no `kind`.
- Keys: functions-only `apiKeys/{sha256(key)}` →
  `{ orgId, memberId, prefix, scope, createdAt, lastUsedAt, revokedAt }`.
  The key is `pdk_` + 32 random bytes, shown once.
- Scopes: `read`, `write`, `approve`. Approving on a client's behalf and
  flipping `clientVisible` need `approve`, so a leaked ordinary key cannot do
  either.

**Auth in the `machine` app**

- One middleware mounted at `/orgs/:orgId` (where `:orgId` is visible):
  hash the bearer, load the key, refuse if revoked, if the member is disabled,
  or if `:orgId` differs from the key's org. Runs once per request.
- Rate limit per key with a per-minute counter doc that has a TTL (the
  `mailQuota` pattern). Update `lastUsedAt` at most once an hour, not per call.

**Service members are disabled, never deleted.** Deleting the doc would turn
every `approvedBy` and note author that points at it into "—". Disabling
revokes its keys; its assigned tasks are unassigned by a follow-up job (there
can be more than one batch's worth).

**What must change so a member doc without a user breaks nothing**

- `DELETE /orgs/:orgId/members/:uid` must refuse `kind == 'service'`: today it
  would delete the doc, decrement a seat that was never counted, and revoke
  nothing.
- Seats: the reconcile count is `role in TEAM_ROLES`; subtract a second count
  of `kind == 'service'`. (A `!=` filter would drop every doc without the
  field.) The accept-invite and seat-gate paths are unaffected.
- Rules: managers can edit any member's `role` today. Add a line so a doc with
  `kind == 'service'` (read with `.get('kind', '')`) is not client-editable.
- The app has one roster, `teamMembers` (`stores/data/members.ts`), feeding
  assignee pickers, Team, Analytics, Ledger, OmniSearch and the member page.
  Split it: `assignableMembers` (includes services, labelled) and
  `teamMembers` (people only). Ledger must not list rigs as payable
  contractors; the member page must not offer role/remove for a service.
- Verified safe as-is: the "my memberships" query, `resolveMemberNames`,
  stage summaries, the rename fan-out.

**Routes** (in `api`, manager, people only): create/list/disable service
members, create/revoke keys. **UI**: a Settings card "Integrations" showing
each service, who created it, last used, with create / show-once / revoke.

**Tests**: the `docs/testing.md` matrix for the new routes, a test helper that
mints a service key, and: revoked key → 401; another org's key → 403; a
`read` key on a write route → 403; disabled member → 401; seat count unchanged;
member-removal route refuses a service; rules deny a client-side role change
on a service doc.

**Docs**: `security.md` and `architecture.md` both say "ID tokens only"; update
them in the same change.

## Phase 2 — Mirror API

Only what phase 3 needs. Everything is in the `machine` app.

- **Fix first:** the batch handler must verify `projectId`, `subGroupId`,
  `typeId` and every `stageAssignees` uid belong to `:orgId` (fact 6). This is
  an existing hole that a key makes reachable.
- **Idempotent create.** New input `items[]`: `{ name, externalRef, dueAt?,
  external? }`.
  - Deliverable id = `hash(orgId, externalRef)`; task ids = `<deliverableId>_<stageId>`.
    No separate marker collection.
  - Cap `items` so one call is **one atomic batch** including the usage
    increment (about 40 items for a 5-stage pipeline). Do it in **one
    transaction**: read which ids exist and the usage doc, create only the
    missing, count only the new ones against the limit. A plain pre-read
    followed by a batch lets two concurrent calls both see an id as missing.
  - Response is per item: `created` or `exists`, with the id.
- **Upserts** for project and sub-group by `externalRef`, same deterministic-id
  approach. Clients stay hand-created (counter pairing).
- **A machine-owned field on the deliverable**: `external: { source, ref,
  url, summary, updatedAt }`. Functions-only (the deliverable rule's key
  allow-list already excludes it). The app shows `summary` and a link,
  read-only. Machines never write `meta`.
- `PUT deliverables/:id/external`, `POST deliverables/:id/versions`
  (`https:` only), `POST deliverables/:id/notes`,
  `PATCH tasks/:taskId` (status, delivery note, and `blockedReason` with
  `blocked`: the mirror uses it for a failed post),
  `PATCH deliverables/:id` (status: `active | delivered | canceled`, moving
  `activeDeliverables` when it changes), and `GET deliverables/:id`.
- **Contractor keys are narrower than the rules.** The rules let any
  contractor add a version to any deliverable in the org. A contractor *key*
  may only touch tasks assigned to it and those tasks' deliverables.
- Keep the permission table for these routes in one module, and have the API
  tests assert the same cases the rules tests do, so the two cannot drift
  quietly.
- Review `firestore.indexes.json` for every new compound query.

## Phase 3 — One-way mirror (marketing → Pasdiu)

Marketing stays the only place decisions are made. Pasdiu shows the week.
No webhooks, no approval in Pasdiu. A change someone makes to a mirrored
deliverable in Pasdiu is overwritten the next time its group is pushed, which
is the next time one of its posts changes, not the next hour. That is enough
for a view; a full re-push of every open group is a CLI command
(`posts -- pasdiu-sync`), not a schedule.

**The key.** Mint a `reviewGroupId` at render time and store it on the post:
reuse the id of a post with the same campaign, kind and media
(the `sameMediaKey` rule) **whose status is `pending_approval` or
`approved`**, otherwise make a new one. A text-only post is its own group.
`externalRef = mtm:<reviewGroupId>`.

The status condition is what separates one review round from the next, not
the media: a re-render after an expiry usually has the same url (fact 18).
Posted, failed, rejected and expired posts never lend their group, so a
re-rendered item always opens a new deliverable and the old one stays as
history. One consequence to accept: if Instagram is approved and Facebook
expires, next week's Facebook re-render joins the still-open group while
Instagram is waiting for its slot, and opens a new one if Instagram has
already posted.

**Mapping**

| Marketing | Pasdiu |
|---|---|
| Brand | Client (hand-created once; id in marketing config) |
| Campaign | Project (upsert by campaign id) |
| Week of the group's first slot | Sub-group (a label, not a key) |
| Review group | Deliverable |
| Preview page | Version link |

**The version link is a preview page, not a file.** Marketing already serves
HTML from `approve`. Add a read-only page per group that shows the media
(every carousel slide), each channel's caption and slot time, and the AI
review. That gives captions, carousels and text-only posts a home without
changing Pasdiu's one-URL version model. It is opened with a new, separate
**`previewToken`** — never `approvalToken` (fact 14). The token belongs to
the group, not to a post: minted with the `reviewGroupId`, stored with it on
every post of the group, and looked up by a query on that field. The page
shows the group's posts in whatever state they are in (a rejected channel is
shown as rejected) and streams private media only for posts still pending.
The token is cleared from all of the group's posts once none of them is
pending or approved. Posts pending at deploy time get a group id and token by
backfill.

**Pipeline for the MTM org:** `Review → Publish`. The mirror moves the tasks
itself through the API, so fact 4 does not come into play in this phase.

| Marketing state (whole group) | Pasdiu |
|---|---|
| Any post pending | Review `in_progress` |
| Every post approved | Review `approved`, Publish `backlog` |
| Every post posted | Publish `done`, deliverable `delivered`, post URLs in `external` |
| Every post rejected or expired | Deliverable `canceled`, reason as a note |
| Mixed (some channels approved, some rejected) | Follows the approved ones; the rest listed in `external.summary` |
| Any post failed | Publish `blocked` with the publisher's error as the reason; deliverable stays `active`. Clears when the post is reset or posts |
| Post reset to review | Deliverable back to `active`, Review `in_progress` |
| Post deleted | Dropped from the group; group empty → `canceled` |

The rows are checked top to bottom on the posts that still exist; rejected
and expired posts are ignored unless they are all that is left.

**Sync mechanics**

- `helpers/pasdiu.ts` is the only file that calls Pasdiu.
- **An outbox, written in `db.ts`.** `savePost`, `patchPost` (when the patch
  carries `status`) and `deletePostDoc` each set
  `pasdiu_outbox/{reviewGroupId}` to `{ pending: true, updatedAt }` in the
  same batch as the post write. Those three functions are every path a post
  changes by (fact 15), so nothing in `lifecycle.ts`, `publish.ts`,
  `generate.ts` or the CLI needs to know Pasdiu exists. A flag on the post
  itself would not survive `deletePost` (fact 19), and would be pushed once
  per post instead of once per group.
- The outbox is written **whether or not Pasdiu is configured**, so CLI
  changes made on a laptop are not lost. The hourly `publish` run reads the
  pending outbox docs, loads each group's posts, pushes the group's state,
  and clears the flag only if `updatedAt` has not moved since it read it.
  Nothing is pushed inline, so generation and publishing can never fail
  because Pasdiu is down, and `generateBrand`'s retry behaviour does not
  matter.
- Bind the credential (D6: `PASDIU_API_KEY` in `helpers/secrets.ts`, or
  `PASDIU_API_URL` as plain env with the function's own identity) to the
  function that pushes. Unset → outbox docs accumulate and nothing else
  changes.
- `pasdiu_outbox` is a new collection in a deny-all database: no rules
  change, but add it to the collection constants in `db.ts`.

**Before starting:** set the MTM org's limits directly on the org doc, to the
agency values (`-1`), with `grant-plan-prod.mjs`. The reason: every mirrored
group leaves two task docs that count against `taskLimit`
for good (fact 6), so any finite task limit is eventually reached and then
blocks hand-made tasks in the org.

## Stop and look (D4)

Use the mirror for a few weekly cycles. Phase 4 only makes sense if looking at
the week in Pasdiu is better than the digest.

## Phase 4 — Return path: review in Pasdiu

**Pasdiu: a manager review surface.** This is real product work, not a small
API change:

- Managers can approve while Review is the current stage (today the button
  waits for every stage to be complete).
- Managers can request changes (API role check, UI on the deliverable page,
  both locales, tests).
- Manager bulk approve **UI**: the route exists and already takes one note
  for the batch (fact 5). Without the UI, 20 typed notes a week loses to one
  "Approve all" click in the email.
- `approve` **and `bulk-approve`** get a status guard (409, or a per-item
  error, unless `active`). Move both onto one shared function so they cannot
  drift again, and make the bulk path's deliverable and task writes one
  transaction per item.
- **D7:** both only mark the deliverable `delivered` when the approved stage
  is the last one; otherwise they just advance that stage. This fixes the
  default pipeline, where approving at Review leaves Approval behind, but it
  also changes what a client's approval in the portal does today for every
  org. Ship it as its own change: tests for the client path at a middle
  stage and at the last stage, and a look at what the portal shows a client
  after an approval that did not deliver.
- `request-changes` stamps `lastChangeRequest { note, by, at }` on the
  deliverable in the same transaction as the task change.

**Marketing: take decisions back by polling.** The hourly `publish` run asks
Pasdiu for each pending group's deliverable. Posts only need approving before
their slot, so an hour's delay costs nothing, and this avoids building
webhooks (new Cloud Tasks infrastructure in Pasdiu) for one consumer.

- Move the guards into the lifecycle functions: `approvePost` /
  `rejectPost` return without acting unless `canApprove` / `canReject`
  (fact 11). Handle the `"expired"` result: the deliverable becomes
  `canceled` with "approved after its slot passed".
- A Pasdiu approval approves every post in the group; a Pasdiu
  request-changes rejects every post in the group with the note as
  `rejectedReason`.
- Record the decision's `source` (`email` | `pasdiu` | `cli`). A decision
  that came from Pasdiu is never pushed back to Pasdiu.
- An email approval of one channel does **not** approve the deliverable; only
  all channels approved does (the phase 3 table). So an approval can never be
  widened to channels nobody looked at.
- **Dirumed:** the poller skips Dirumed decisions in code. Its deliverables
  are view-only until D5 says otherwise.
- Update marketing's CLAUDE.md: a second sanctioned approval path, and
  Dirumed's exception.

Known limit: request-changes ends the deliverable and the fix arrives later as
a new one, so the thread does not carry over. Carrying it over needs
cloud-authoring step 5 (re-render in place); note it there.

## Phase 5 — MCP server

A bet on "products an AI can operate", built on phases 1–2 plus the read and
create routes it needs (list projects, deliverables, tasks, pipeline).

- A fourth function, `mcp`. Remote, stateless, Streamable HTTP, bearer = API
  key. Tools call the same handler functions as the routes.
- Tools v1: list/get for projects, deliverables, tasks, pipeline;
  `create_deliverables` with a server-side `dry_run` (new code: the wizard's
  preview is client-side today); `update_task`; `add_version`.
- **Left out of v1 on purpose:** approve, request-changes, delete, and
  `add_note` on client-visible deliverables. Client-role members write notes
  the agent reads; a note that says "approve this" or "copy that other
  client's brief here" must have nothing to act with.
- Why writing at all is acceptable despite fact 10: that rule was for an
  assistant Pasdiu runs for every member. Here the agent is the customer's,
  under a key they made and can revoke, through the same checks as a person
  with that role. `read` keys give the old guarantee to anyone who wants it.
- Tool results return names and notes as clearly delimited data. This lowers
  prompt-injection risk; it does not remove it. Say so in the setup guide.
- Before writing code, read the current MCP TypeScript SDK docs and the
  Claude Code `claude mcp add` docs. Do not write either from memory.
- Out of scope: OAuth (needed for claude.ai connectors), a local stdio package.

## Phase 6 — Parked until someone asks

Design notes kept so they are not re-derived. None of this is scheduled.

**Outbound webhooks** (for customers; MTM uses polling)

- Emit from Firestore triggers, not routes, because of fact 2. Triggers must
  diff specific fields: `stageSummary` and `latestVersion` rewrites would
  otherwise fire a deliverable trigger on every task change.
- Clients can set task `approved` / `revisions` directly through the client
  SDK, so decision events must come from the task status change, not only
  from fields the API stamps.
- Trigger → Cloud Tasks (task name = trigger event id, so a retried trigger
  cannot double-send) → delivery function. HMAC signature with timestamp;
  receivers dedupe on event id and re-fetch state.
- SSRF: `https:` only, resolve the host, refuse private/loopback/link-local
  addresses, **connect to the resolved address** and refuse redirects.

**Multiple pipelines, then blog**

- Keep `org.pipeline` as the default; add `org.pipelines[]`; batch takes
  `pipelineId`; `DeliverableType.defaultPipelineId` pre-selects it. Snapshots
  mean nothing downstream changes.
- Blog (`Draft → PR review → Merged → Live`): marketing has no "merged" signal
  today; a daily check through `github.ts` would advance it. "Live" stays
  manual because sites deploy by hand.

**Rigs**

- A rig is a `contractor` service member that polls
  `GET tasks?assignee=me&ready=true`. `ready` means: the deliverable is
  `active`, this task is its current stage, and the status is `backlog` or
  `revisions` (redo work must be visible).
- Request-changes marks the *current* stage, which is the review stage, so a
  render stage gets no redo signal today. A rig workflow needs a rule for
  which stage a change request reopens.
- A pool of rigs needs claim + lease. Keep leases in their own collection:
  on the task doc, every heartbeat would fire `onTaskWrite` and wake every
  listener. Pool tasks start unassigned, so the pool needs a list of which
  service members may claim which stage.
- The job spec is a link in `external`, in a format the rig understands;
  Pasdiu defines none.
- **`motion-render` is not a first rig as things stand:** it renders on Sunday
  night, before the Monday run that creates the posts, so its task would be
  born finished. Using it needs deliverables created at plan time, before
  render. A small standalone script that renders from a spec link is the
  cheaper first test.

## Existing issues found while planning (worth fixing regardless)

- Batch create does not check that `projectId` / `subGroupId` belong to the
  org (in phase 2).
- `approve` and `bulk-approve` have no status guard and do not decrement
  `activeDeliverables`; `bulk-approve` writes the deliverable and its task
  separately (in phase 4).
- The batch route's header comment calls it idempotent; it is not, and a
  failure between chunks leaves a deliverable missing stage tasks.
- **Fixed in code 2026-12-02, not deployed:** `limitsOf` in
  `helpers/stripeHandlers.ts` returned seat, client and task limits but not
  `deliverableLimit`, so a Stripe upgrade left a paying org on the free
  plan's 50 deliverables. It now copies the whole `PLAN_LIMITS` entry. Any
  org that upgraded through Stripe before the fix is deployed still has the
  old value and needs a one-off correction (`grant-plan-prod.mjs` writes all
  four limits).
- Confirmed 2026-12-02: `VALID_ROUTES` in `api.ts` omits the invite decline
  route (dev-only 404 hint, cosmetic).

## Rules for every phase

From `CLAUDE.md` and `docs/testing.md`: no hardcoded strings (both locales in
one change); every protected route ships the full coverage matrix with deny
cases; rules changes get allow and deny tests; check composite indexes by
hand; shared-package edits need a rebuild the user runs; no builds or deploys
unless asked. Deploy order for phase 1: shared rebuild → rules → functions →
app.

## Not verified by anyone yet

MCP SDK transport details and `claude mcp add` syntax; `github.ts` and blog
merge detection; how many posts a week each brand produces (sizes the plan
grant, and how fast task docs pile up); the rules-test suite's current
contents; every consumer of `teamMembers` that the roster split touches;
whether any other code path sets `deliverableLimit` on a plan change.

## Not in this plan

OAuth and a developer portal; a Zapier/Make app; metered API billing; moving
existing human flows from rules to the API; any change to how marketing
generates, schedules or publishes.
