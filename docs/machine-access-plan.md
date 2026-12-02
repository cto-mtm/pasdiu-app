# Machine access — the hybrid pipeline test, then keys, MCP, rigs

Status: **plan, nothing built.** Written 2026-11-18 as a one-way mirror of
marketing's posts into Pasdiu. **Redirected 2026-12-02 (Luis):** test the
hybrid pipeline directly instead. MTM's own content runs through Pasdiu as
real multi-stage deliverables, with machines and Luis as assignees on the
same board, and review (including "approve all") happens in Pasdiu. Later
the same day: many workflows per workspace became a phase of its own, and
the brief became the way context reaches whoever does a stage, campaign
creation moved into Pasdiu as phase 6 (campaigns made there live in
marketing's database), and Dirumed lost its special handling. The
mirror design this replaces is kept in
`docs/archive/machine-access-plan-mirror-design.md`. Spans `pasdiu-app` and
`mtmcya-marketing`.

## Goal

Two things at once, with MTM as the first and only user:

1. **Test Pasdiu for real.** It has no users and little real-world use. Run
   every brand's weekly content through it end to end and fix what breaks.
   All five at once on purpose: juggling several brands is part of what is
   being tested.
2. **Make the marketing process better.** Today the work is spread over a
   CLI, a Sunday job, a Monday job and an email. The aim is one board that
   shows every piece of content and where it is, and a change request that
   stays attached to the piece it is about.

The idea underneath is unchanged: **a machine is a member of the
workspace.** The render job and the publisher are service members with
tasks assigned to them, next to Luis's.

**Scope (Luis, 2026-12-02).** Pasdiu is where content gets made: campaigns,
videos, photos, carousels. Measuring how it performed stays in
mtmcya-marketing (metrics, the weekly report, the dashboard). What the
numbers say comes back into Pasdiu only as lines in a brief.

Customer-facing access (API keys, an MCP server for a customer's agent,
render rigs that pull work) comes after this test says the product is worth
it. The deliverables README's "do not build until someone asks" list still
applies to all of it.

## What "hybrid" means here

One deliverable per piece of content, four stages:

| Stage | Who | Done when |
|---|---|---|
| Storyboard | Luis (with Claude) | The plan item is marked ready |
| Render | machine: the render job | A render of the current version exists |
| Review | Luis | He approves, or sends it back with a note |
| Publish | machine: the publisher | It is live on every channel that took it |

A send-back returns the **same deliverable** to Storyboard, with the note on
it; the fix comes back as version 2. That is the part the email cannot do.

**A carousel is one deliverable**, not one per slide. It is one plan item
in marketing, its version link opens a page showing every slide, and a
comment about slide 3 is a note on that deliverable.

**Screen recordings are a different workflow, not a special case.** A demo
clip (fact 27) is real footage of the app, recorded on a laptop against a
demo environment. No cloud machine can make it today, so its workflow is
`Pick clip → Record → Review → Publish` with Record assigned to a person.
The board then shows it honestly as waiting on that person, and it is one
of the reasons phase 2 (many workflows) comes before the board.

**Delegating and automating are the same move.** Every stage has an
assignee. Handing a stage to a hire, or to a machine, is reassigning it;
nothing else about the workflow changes. The plan is built so that each
stage Luis holds today can be given away one at a time.

## Who owns what

**Pasdiu orchestrates; marketing executes.** Pasdiu says what is being
made, who holds each stage and what was decided. Marketing renders,
schedules, publishes and measures. The line between them is the machine
API. Working in marketing directly (the CLI, an email link) stays possible:
it is a bypass, and the sync reports it to Pasdiu so the board is never
wrong for more than an hour.

Data is copied between the two on purpose, and every piece has exactly one
owner. A sync never writes to the owner's side.

| Data | Owner | What the other side holds |
|---|---|---|
| Brand identity, voice, guardrails | Marketing (git) | Read-only brief lines on the client |
| Campaign made before phase 6 | Marketing (git) | Read-only brief lines on the project |
| Campaign made in Pasdiu (phase 6 on) | Marketing (Firestore `campaigns/`) | Read-only brief lines on the project; and a snapshot file on GitHub, which is a record and never read back |
| Plan item: storyboard, captions | Marketing (Firestore `plans/`) | Summary lines and a link on the deliverable |
| Media | Marketing (Storage) | A link |
| Slots, posts, publish state | Marketing | Stage status |
| Metrics and reports | Marketing | Nothing |
| Workflows, members, assignees | Pasdiu | Ids in marketing's config |
| Status of a stage a person holds (Storyboard, Review) | Pasdiu | Applied to the plan item or the posts |
| Status of a stage a machine holds (Render, Publish) | Marketing | Reported onto the task |
| Send-back notes, lines people add to a brief | Pasdiu | Copied into the plan item's note |

**The stage-ownership rule.** Whoever holds a stage owns its status, in the
system where they work.

- *Storyboard and Review are Luis's, so Pasdiu owns them.* Marking
  Storyboard done in Pasdiu sets the plan item `ready` in marketing.
  Approving or sending back in Pasdiu approves or rejects the posts.
- *Render and Publish are the machines', so marketing owns them.* Pasdiu
  shows what marketing reports and never drives them (until rigs, phase 9).
- *A bypass is reported, not fought.* If an item is marked ready from the
  CLI, or approved from an email, marketing changed first: the sync moves
  the Pasdiu task to match and records where the change came from. The
  first change wins; the later one is dropped and the loser's side is put
  back in line.
- When a stage is reassigned from a person to a machine (or back), its
  owner moves with it. That is the whole cost of automating a stage.

**Where there is no single owner, the product says so.** Three places, each
announced where the person will see it:

- *Review during the email overlap* (D9): two doors for two weeks. The
  review queue shows a line saying decisions can also arrive by email, and
  every decision shows its source.
- *A synced deliverable:* its page carries a visible "kept in sync from
  mtmcya-marketing" mark, machine-supplied brief lines are labelled with
  their source and are read-only, and a field a person may not change is
  not editable rather than silently overwritten later.
- *A stage changed outside Pasdiu:* the task shows "changed in marketing"
  with the time, so a status that moved without anyone touching it in the
  app is never a mystery.

When this plan adds a new copy of anything, it adds a row to the table
above. A copy with no row is a bug in the plan.

## The brief: how context reaches whoever does the work

The quality of a stage's output depends on what its worker was told, and
that is as true for a render job or an agent as for an editor. So the brief
is treated as part of the architecture, not as a notes field.

**Today** (fact 24) the brief is the chain of notes on client → project →
sub-group → deliverable, which people edit in the app. A task adds its own
description and a hand-off note; a version adds a link and a note; and
there is a comment thread. Three things are missing: a stage has no
instructions of its own, a machine has nowhere safe to put what it knows,
and nothing gathers all of it for the worker about to start.

**What this plan adds**

1. **Stage instructions.** Each stage of a workflow says what it must
   produce and what done looks like (phase 2). Written once per workflow,
   read on every task of that stage.
2. **Machine-supplied brief fields.** A machine writes its own fields on
   the client, project and deliverable, shown read-only in the brief next to
   what people wrote, with the source named. People's notes are never
   overwritten by a sync (phase 3).
3. **The task packet.** One read that returns everything the worker of a
   task needs, in a fixed order: the brief chain from client down to
   deliverable, the stage's instructions, what the previous stage handed
   over, the latest version, and any open change request (phase 3). The
   brief drawer in the app shows the same thing to a person.

**Which way it flows in the MTM test**

- Marketing → Pasdiu: the brand's product summary, voice and guardrails on
  the client; the campaign's strategy on the project; the item's hook,
  premise, pillar, call to action, channels and captions on the
  deliverable. Long material (the storyboard, the full guardrails) is a
  link, not a copy. Marketing's git and Firestore stay the source of truth.
- Pasdiu → marketing: the send-back note, and anything a person added to
  the deliverable's brief. Marketing reads the packet and puts it in front
  of whatever revises the item: the plan doc's note today, the prompt of
  the "Request change" step later. This is the loop that should raise
  output quality: the reviewer's words reach the reviser intact, attached
  to the piece they are about.

**One caution.** A packet mixes text from people with different roles. To a
machine that reads it, text written by a client is information, never an
instruction. The packet labels every part with who wrote it and their role
so a consumer can tell them apart.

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

**Added for the hybrid pipeline (2026-12-02)**

20. The stable unit in marketing is the **plan item**:
    `plans/{campaignId}__{slug}`, status `draft | ready | archived`. For a
    motion item the render job records `render` on that doc (video, cover,
    `itemHash` of the version it rendered, the AI review's score and
    summary). One item becomes one post per channel. The queue cursor is
    per campaign and channel (`nextPlanItem` in `generate.ts`), so two
    channels can take the same item in different weeks.
21. `rejectPost` already sends the item's plan doc back to `draft` with a
    note; expiry only releases the item. So "send back for changes" exists
    in marketing today; what is missing is a place to see it.
22. In Pasdiu a manager may set any status on any task from the app (the
    task rule in `firestore.rules`). Approving a Review stage or sending it
    back to `revisions` therefore needs no new route and does not go through
    `approve` at all. There is no screen that does it for many at once.
23. The weekly clock: render job Sunday 20:00, `generate` Monday 07:00,
    `publish` hourly (America/Caracas). A sent-back item is re-rendered the
    next Sunday and reviewed the week after. The planner and "Request
    change" steps of `docs/cloud-authoring-plan.md` (4 and 5) are not built.

**Added for workflows and the brief (2026-12-02)**

24. The brief in the app is the `meta` arrays (label + value) on client,
    project, sub-group and deliverable, shown and edited together in
    `BriefDrawer.vue`. The older `project.brief` (brand, SOP, links) is
    read-only legacy. A task has `description`, `meta` and `deliveryNote`; a
    version has `label`, `note` and one `mediaUrl`. A workflow stage has only
    `name`, `optional`, `clientFacing` and `durationHours`: no instructions,
    no default assignee, nothing that marks it as a review stage.
25. Only three places read the workspace's workflow: `WorkflowEditor.vue`,
    `BatchCreateWizard.vue` and the batch route. Everything else reads the
    deliverable's own snapshot. The project board's columns are task
    statuses, not stages, and the deliverables list draws each row's own
    stages, so deliverables with different workflows can share a project.
26. The current stage is worked out in the browser from a deliverable's
    tasks (`lib/deliverableStage.ts`); nothing stored says which stage is
    current or who holds it. So "everything waiting on me" cannot be asked
    of the database today.

**Added for campaigns and recordings (2026-12-02)**

27. A motion plan item may be a **demo clip** in place of a storyboard:
    `clip: { demo, name }`, real app footage cut from an app demo. It is
    produced on a laptop by `npm run demo -- <brand>/<demo> publish`, which
    uploads it where `generate` looks for a render; the render job skips it.
    Demos record isolated emulators with seeded, fictional data.
28. A campaign in marketing is a TypeScript file in git
    (`brands/<b>/campaigns/…`: strategy, audience, tone, language, channels,
    weight, `requireApproval`, `whenExhausted: "pause"`), registered by an
    import in `brands/index.ts` and shipped by a deploy. Its plan items are
    imported into Firestore with the `plans` CLI. The step that drafts plan
    items from a brief (the planner, step 4 of `cloud-authoring-plan.md`)
    was designed and never built; `docs/planning-phase-plan.md` is the older
    design of the same idea. Keeping briefs in git was a deliberate choice
    there, so that strategy changes are reviewed as diffs.
29. What marketing already knows about past work: every post with its tags
    (`hook`, `pillar`, `cta`, `premise`), daily metrics per post, and a
    weekly report per brand that groups the last eight weeks by kind and
    tag ("What worked"). `docs/timely-content-plan.md` (idea, not built)
    covers date-pinned items and audience moments, which a news campaign
    needs: a pinned item that misses its date is dropped, not queued again.
30. A Pasdiu package is a list of "this many of this type per period" for a
    client and project, with periods `month | quarter | once`. There is no
    weekly period.

## Decisions needed from Luis

| # | Decision | Recommendation | Needed by |
|---|---|---|---|
| D8 | Which brand goes first? | **Decided 2026-12-02:** all five at once (MTM, Dirumed, Pasdiu, Teremu, Lunanul). Running and reviewing several brands side by side is part of the test | — |
| D6 | How do MTM's own machines prove who they are to Pasdiu? | **Decided 2026-12-02:** by Google identity, the way the partner hub does. No API keys yet (explained below) | — |
| D1 | Do service members use paid seats? | **Decided 2026-12-02:** no seats; cap the count per plan | — |
| D2 | Which roles may a service member hold? | **Decided 2026-12-02:** `pm` and `contractor` only | — |
| D5 | Does a decision made in Pasdiu count as the real approval? | **Decided 2026-12-02:** yes, for every brand | — |
| D9 | Do the email digests keep going? | **Decided 2026-12-02:** yes for the first two weeks of phase 5, as the comparison; then off | — |
| D4 | After three or four weekly cycles: is this better than CLI + email? | This is the stop-and-look | After phase 5 |
| D3 | Is the API a paid feature? | **Decided 2026-12-02:** decide when the first customer wants a key | Phase 8 |
| D10 | Where does a new deliverable's workflow come from by default? | **Decided 2026-12-02:** its deliverable type; the person creating the batch can change it. A project default only if you find yourself overriding often | — |
| D11 | Does campaign creation (phase 6) come before the same-week re-render (phase 7)? | **Decided 2026-12-02: yes** | — |
| D12 | Are campaign proposals separate deliverables you approve one of, with the rest canceled? | **Decided 2026-12-02: yes** | — |
| D13 | Where does a campaign made in Pasdiu live? | **Decided 2026-12-02 (third pass): in marketing's database**, reviewed in Pasdiu. Brand identity and guardrails stay in git. GitHub gets a snapshot as a record, with no merge and no deploy. (Earlier the same day this read "a pull request on the marketing repo"; that was dropped because every campaign would wait on a hand merge and deploy, a hire would need GitHub and deploy rights, and full automation would mean a function shipping changes to its own repo) | — |
| D7 | Should `approve` stop delivering a deliverable at a middle stage? | **Decided 2026-12-02:** yes, as its own fix. This plan no longer depends on it (fact 22) | — |

**D6 in plain words.** An API key is a long password that a program sends
with every request. The server stores a fingerprint of it, and whoever
holds the key is treated as the member it belongs to. Keys are how
*outside* software gets in: a customer's script, a customer's AI agent.
Building them properly means generating, showing once, storing, revoking,
rate limiting and a settings screen.

MTM's own machines do not need one. They run on Google Cloud, where each
already has an identity Google vouches for, and Pasdiu can check that
identity directly. That is how the partner hub talks to Pasdiu today
(fact 17): nothing to store, nothing to leak. Since Pasdiu has no customers
yet, nobody needs a key, so keys move to phase 8 and are built when the
first outside program needs to get in.

**Dirumed (Luis, 2026-12-02).** Dirumed gets no special handling in this
plan. Its only pipeline rule is never showing real patient data, and its
recordings come from demo environments with seeded data, so that cannot
happen. This replaces the earlier "Dirumed approvals stay email only".
Marketing's CLAUDE.md was changed the same day to match (fact 16 quotes the
old wording). What Dirumed may *claim* is a separate matter that lives in
its brand guardrails and product guide. Those now allow HIPAA to be
explained and named as the technical standard the app is built to, never
"HIPAA-compliant"; efficacy claims are still out.

## Order and size

| Phase | What | Repo | Size |
|---|---|---|---|
| 0 | Run one week by hand | — | S |
| 1 | Machine members (no keys) | pasdiu | M |
| 2 | Workflows: many per workspace, and what a stage knows | pasdiu | M |
| 3 | Machine API, with the task packet | pasdiu | M |
| 4 | The board: every item, its stage and its brief, kept current by marketing | marketing | M–L |
| 5 | Decide in Pasdiu: review queue, approve all, send back | both | L |
| — | **Stop and look (D4)** | | |
| 6 | Campaign creation: proposals, pick one, a drafted content plan | both | L |
| 7 | Tighten the loop: re-render and re-review in the same week | marketing | M |
| 8 | API keys, then the MCP server | pasdiu | L |
| 9 | Parked until asked: webhooks, blog, rigs | both | — |

Phases 1 and 2 do not depend on each other and can be built in either
order. Phase 2 is ordinary product work: it is worth having even if the
machine side stopped tomorrow.

## Building this

For whoever executes a phase (the plan is to run the build with Opus, one
phase per session):

- **Start clean.** On 2026-12-02 both repos had uncommitted work: in
  `pasdiu-app` the `limitsOf` fix and this plan; in `mtmcya-marketing` the
  Dirumed guardrail changes on top of older unrelated edits. Commit or set
  aside before a phase starts, so its diff is its own. MTM repos commit
  straight to `main`.
- **Read first:** each repo's `CLAUDE.md`; in Pasdiu also `docs/testing.md`,
  `docs/i18n.md`, `docs/deliverables/README.md` and `docs/partner-api.md`.
- **Order:** 2, then 1, then 3, 4, 5. Phase 2 goes first because it stands
  alone and the hand week (phase 0) can run beside it.
- **Check the facts a phase leans on before writing code.** They were true
  when written; line numbers have drifted and some were never verified
  (see the end).
- **Done means:** the phase's tests pass
  (`cd firebase && npm run test:integration` in Pasdiu,
  `npm run functions:test` in marketing), both locales are updated for any
  new string, the docs the phase names are updated, and this plan says what
  was built and what turned out different.
- **Luis does, not the builder:** rebuilding `shared` in Pasdiu, every
  deploy, the IAM binding that lets marketing's service accounts call the
  `machine` function, raising the MTM workspace's limits, and the hand week.

---

## Phase 0 — Run one week by hand

Before any code. **First raise the MTM workspace's limits** to the agency
values with `grant-plan-prod.mjs`: the free plan allows three clients, and
this needs five. (If MTM has no workspace in production Pasdiu yet, create
one first.)

Then, in that workspace: set the pipeline to `Storyboard → Render → Review →
Publish`, create each of the five brands as a client and each active
campaign as a project, and create one deliverable per plan item due in the
coming week (the wizard is enough). There is only one workflow until
phase 2, so demo clips will sit awkwardly in it; note how. Then live the
week in it: mark Storyboard done when an item is ready, paste the preview link as a version after Sunday's
render, do the review by setting the Review task to approved or revisions
with a note, mark Publish done as posts go out.

With five brands this is real work: expect an hour to set up and some
minutes every day, and more deliverables than is comfortable to keep
current by hand. That discomfort is data. If it is too much to keep up,
keep all five brands but only their motion items.

It answers four things:

- **How does juggling feel?** Can you see one brand's week without the other
  four in the way, and all five at once when you want that? Is it clear
  which brand a card belongs to at a glance? Write down every place you
  lost track.
- Does the board show the week better than `npm run posts` and the email?
- What is missing or broken in Pasdiu for a reviewer who is also the
  manager (fact 5)? Write each one down.
- How often do an item's channels land in different weeks (fact 20)? If it
  is common, the "one deliverable, several rounds" rule in phase 4 matters;
  if it is rare, it can stay crude.

**Expect to fix things on the way (Luis, 2026-11-20).** Pasdiu has had little
real-world use, and both codebases may need improving as this proceeds. So in
every phase: before building on an existing route, rule or trigger, run its
tests and exercise it once against the emulators; treat "the code does X
today" in the facts above as a description, not as proof X is intended; and
when something turns out broken, fix it in its own change with its own test,
before the feature that depends on it. Bugs found go in "Existing issues"
below so they are not lost.

## Phase 1 — Machine members (no keys)

**A separate function for machines.** Add a third HTTP function, `machine`
(after `api` and `partnerApi`), with its own Express app, its own
`maxInstances`, and only the routes machines may call. The existing `api`
function never accepts machine callers. Build it the way `partners/` is
built (fact 17): an app factory the tests can mount, and the rest of the
code reaching it through one module. Shared behaviour moves into plain
handler functions that take a *principal* (`{ memberId, orgId, role }`) and
are called from both apps.

**Who is calling.** Reuse the partner API's check (`partners/auth.ts`):
Cloud Run IAM admits only named service accounts, then the code verifies
the Google ID token's audience and email. A functions-only collection maps
the caller to a member: `machineCallers/{email}` → `{ orgId, memberId }`.
Two callers to start, both in the `mtmcya-marketing` project: the functions'
runtime account (sync, publish) and the render job's account. One
middleware at `/orgs/:orgId` resolves the principal and refuses a caller
whose org differs or whose member is disabled.

**Service member.** `orgs/{orgId}/members/svc_<random>` with
`kind: 'service'`, `role`, `displayName`, `createdBy`, `createdAt`,
`disabledAt`. No Firebase Auth user. Human docs have no `kind`. Created by
a script for now (`grant-plan`-style); no UI until phase 8.

**Service members are disabled, never deleted.** Deleting the doc would turn
every note author and assignee that points at it into "—".

**What must change so a member doc without a user breaks nothing**

- `DELETE /orgs/:orgId/members/:uid` must refuse `kind == 'service'`: today it
  would delete the doc and decrement a seat that was never counted.
- Seats: the reconcile count is `role in TEAM_ROLES`; subtract a second count
  of `kind == 'service'`. (A `!=` filter would drop every doc without the
  field.) The accept-invite and seat-gate paths are unaffected.
- Rules: managers can edit any member's `role` today. Add a line so a doc with
  `kind == 'service'` (read with `.get('kind', '')`) is not client-editable.
- The app has one roster, `teamMembers` (`stores/data/members.ts`), feeding
  assignee pickers, Team, Analytics, Ledger, OmniSearch and the member page.
  Split it: `assignableMembers` (includes services, labelled) and
  `teamMembers` (people only). Ledger must not list machines as payable
  contractors; the member page must not offer role/remove for a service.
- Verified safe as-is: the "my memberships" query, `resolveMemberNames`,
  stage summaries, the rename fan-out.

**Tests**: the `docs/testing.md` matrix for the `machine` app, copying the
partner API's auth tests (no token → 401, caller not listed → 403,
unconfigured → 503), plus: caller mapped to another org → 403; disabled
member → 401; seat count unchanged; member-removal route refuses a service;
rules deny a client-side role change on a service doc.

**Docs**: `security.md` and `architecture.md` describe who may call what;
update them in the same change.

## Phase 2 — Workflows: many per workspace, and what a stage knows

Asked for by Luis 2026-12-02, which takes it off the deliverables README's
"do not build until someone asks" list. Update that README in the same
change.

**Many workflows**

- The workspace keeps a list: `org.workflows[]`, each `{ id, name, stages }`.
  `org.pipeline` stays as the default so nothing existing changes; a
  migration is not needed because a workspace with no list has exactly one
  workflow, the one it has now.
- **Chosen when a batch is created**, one workflow per batch. The batch
  route takes `workflowId` and snapshots that workflow's stages, as it
  snapshots the single one today. Stored per deliverable, which is already
  how the data works (fact 25).
- **Default from the deliverable type** (D10): `DeliverableType` gains
  `defaultWorkflowId`; the wizard pre-selects it.
- The settings editor becomes a list of workflows with the same stage
  editor inside each. A workflow that deliverables were made from can be
  edited or removed freely, since they carry their own copy.
- Stage ids must be unique across the workspace's workflows, not only
  within one, so a task's `stageId` can never be read against the wrong
  workflow.
- The rules already let a manager write `pipeline` on the org doc; add
  `workflows` to that allow-list, with allow and deny tests.

**What a stage knows.** Four optional fields on a stage, all snapshotted
with the rest:

| Field | Meaning | Used by |
|---|---|---|
| `instructions` | What this stage must produce and what done looks like | The task packet (phase 3); shown on the task page |
| `kind` | `work` or `review` | The review queue (phase 5) lists only review stages |
| `sendBackTo` | For a review stage: the stage a send-back reopens | Send-back (phase 5). Without it a change request only marks the review stage itself, and the stage that must redo the work is never told |
| `defaultAssignee` | A member id | The wizard pre-fills it, so Render is always the render machine |

**Not in this phase:** a template library shared between workspaces,
changing the workflow of a deliverable that already exists, or branching
stages.

**Tests:** the batch route with a `workflowId` from another workspace → 404;
an unknown id → 400; a workspace with no list behaves exactly as today;
`sendBackTo` pointing at a later or missing stage is rejected by the schema.
Shared-package change: Luis rebuilds `shared` before anything type-checks.

## Phase 3 — Machine API

Only what phases 4 and 5 need. Everything is in the `machine` app.

- **Fix first:** the batch handler must verify `projectId`, `subGroupId`,
  `typeId` and every `stageAssignees` uid belong to `:orgId` (fact 6).
- **Idempotent create.** The call names `projectId`, `workflowId` and
  `typeId` (phase 2); new input `items[]`: `{ name, externalRef,
  stageAssignees?, external? }`.
  - Deliverable id = `hash(orgId, externalRef)`; task ids = `<deliverableId>_<stageId>`.
    No separate marker collection.
  - Cap `items` so one call is **one transaction** including the usage
    increment (about 40 items for a 5-stage pipeline): read which ids exist
    and the usage doc, create only the missing, count only the new ones
    against the limit. A plain pre-read followed by a batch lets two
    concurrent calls both see an id as missing.
  - Response is per item: `created` or `exists`, with the id.
- **Upsert** for project by `externalRef`, same deterministic-id approach.
  Clients stay hand-created (counter pairing).
- **A machine-owned field** on the deliverable, and on the project and
  client: `external: { source, ref, url, summary, fields[], updatedAt }`,
  where `fields` are label + value pairs like `meta`. Functions-only: the
  deliverable rule's key allow-list already excludes it, but **the client
  and project rules have no allow-list at all** (a manager may write any
  field), so add a condition to both that `external` is unchanged by a
  client-side write, with allow and deny tests. The brief drawer shows `fields` read-only under
  the source's name, beside what people wrote. Machines never write `meta`
  (fact 9), and a sync never touches what a person wrote.
- **The task packet:** `GET tasks/:taskId/packet` returns, in this order,
  each part labelled with its author and role: the brief chain (client,
  project, sub-group, deliverable; people's `meta` and machines' `fields`),
  the stage's `instructions`, the previous stage's hand-off note, the latest
  version, and the unresolved notes. One function assembles it; the brief
  drawer should come to use the same ordering so a person and a machine are
  told the same thing. Cap the size and say when something was cut.
- `PUT deliverables/:id/external`, `PUT projects/:id/external`,
  `PUT clients/:id/external`, `POST deliverables/:id/versions`
  (`https:` only), `POST deliverables/:id/notes`,
  `PATCH tasks/:taskId` (status, delivery note, `dueAt`, and
  `blockedReason` with `blocked`),
  `PATCH deliverables/:id` (status: `active | delivered | canceled`, moving
  `activeDeliverables` when it changes). A deliverable has no due date of
  its own; dates live on its stage tasks.
- **One read for the poller:** `POST deliverables/lookup` with up to 50
  ids, returning each deliverable's status, its stage tasks (id, stage,
  status, assignee) and its unresolved notes. Phase 5 asks this once an
  hour instead of one request per item.
- **Contractor members are narrower than the rules.** The rules let any
  contractor add a version to any deliverable in the org. A contractor
  *machine* may only touch tasks assigned to it and those tasks'
  deliverables.
- Keep the permission table for these routes in one module, and have the API
  tests assert the same cases the rules tests do, so the two cannot drift
  quietly.
- Review `firestore.indexes.json` for every new compound query.

## Phase 4 — The board (marketing keeps Pasdiu current)

Every plan item of every brand is a deliverable from the moment it is
written, and its stages move as the work moves. Nothing is decided in
Pasdiu yet: this phase is the board. Marketing stays the only place state
lives.

**The key.** `externalRef = mtm:<campaignId>__<slug>`, the plan doc id
(fact 20). It never changes when the item is edited, re-rendered, expired or
sent back, so one piece of content is one deliverable for its whole life.
The earlier design's `reviewGroupId` is not needed.

**Mapping**

| Marketing | Pasdiu |
|---|---|
| Brand | Client (hand-created once; id in marketing config) |
| Campaign | Project (upsert by campaign id) |
| Plan item | Deliverable |
| Each render of the item | Version (a link to the preview page) |
| Brand kit: product, voice, guardrails | The client's machine-supplied brief fields |
| Campaign strategy | The project's machine-supplied brief fields |
| The item's hook, premise, pillar, call to action, channels, captions | The deliverable's machine-supplied brief fields |
| The render job; the publisher | Two service members, assigned Render and Publish |
| Luis | Assigned Storyboard and Review |

**Stages**, worked out from the plan doc and the item's posts:

| Marketing state | Pasdiu |
|---|---|
| Plan `draft` (a new item) | Storyboard `in_progress`. From here Pasdiu owns this stage |
| Plan marked `ready` from the CLI (a bypass) | Storyboard `done`, marked "changed in marketing" |
| Plan `draft` because a post was rejected (fact 21) | Storyboard `revisions`, the reason as a note; Render back to `backlog` |
| Plan `ready`, no render of the current version | Storyboard `done`, Render `in_progress` |
| Render of the current version exists, no posts yet | Render stays `in_progress`; new version with the preview link; the AI review's score and summary as a note |
| Posts exist, some `pending_approval` | Render `done`, Review `in_progress`; the Review task's due date = the first slot |
| Every live post `approved` | Review `approved`, Publish `backlog` |
| Any post `failed` | Publish `blocked` with the publisher's error |
| Every live post `posted` | Publish `done`, deliverable `delivered`, post links in `external` |
| Posts expired unreviewed | Render back to `in_progress` with a note saying so (the item is queued for a new slot); Review `backlog` |
| A channel takes the item in a later week (fact 20) | Deliverable back to `active`, Review `in_progress`, Publish `backlog`: a second round on the same deliverable |
| Plan `archived`, or deleted | Deliverable `canceled` |

"Live" means not rejected and not expired.

**Render ends when the item has posts, not when the video exists.** A
render is finished on Sunday night but there is nothing to approve until
Monday's run writes the captions and picks the slots. If Render closed on
Sunday, Review would be the current stage with nothing in it, and the
review queue (phase 5) would show an empty card. So Render means "rendered
and scheduled", for motion and non-motion items alike, and Review is only
ever current when there is something to review.

The machine stages are honest
about one thing: in this phase the render job and publisher still take
their work from marketing's own queue, and the sync reports it on their
behalf. Pasdiu handing work *to* a machine is the rig design in phase 9.

**The version link is a preview page, not a file.** Marketing already serves
HTML from `approve`. Add a read-only page per plan item that shows the media
(every carousel slide), each channel's caption and slot time, and the AI
review. It is opened with a new, separate **`previewToken`** stored on the
plan doc — never a post's `approvalToken` (fact 14). The page streams
private media only while a post of the item is still pending.

**Sync mechanics**

- `helpers/pasdiu.ts` is the only file that calls Pasdiu.
- **Compare, don't flag.** Once an hour, in the `publish` run, for each
  synced campaign: load its plan docs that are not archived and their posts
  from the last two weeks onward, work out the row above for each, and hash
  it. `pasdiu_sync/{planDocId}` keeps the last hash pushed; push only when it
  differs. Record the hash only after the push succeeds. This needs no hook
  in `lifecycle.ts`, `publish.ts`, `generate.ts`, the CLIs or the render
  job, catches deletions for free, and retries a failed push on the next
  run. (The earlier outbox design needed every writer to remember to flag.)
- **It does not undo hand edits, on purpose.** The compare only notices
  changes on marketing's side. Someone moving a synced task by hand in
  Pasdiu stays as they left it until marketing's state for that item next
  changes. That is what lets phase 5 work: an approval made in Pasdiu is a
  hand edit that must survive until marketing has read it. A
  `posts -- pasdiu-sync --force` command re-pushes everything when the
  board has drifted.
- **How it calls Pasdiu:** the way `helpers/mail.ts` already calls the
  mailer, with a Google ID token for the target's URL
  (`getIdTokenClient`). No secret to store.
- **Wiring**, all plain config in marketing: the `machine` function's URL,
  the workspace id, a client id per brand, the member ids for Luis and the
  two machines, and a workflow id and type id per kind of item (motion,
  demo clip, single, carousel).
- Nothing is pushed inline, so generation and publishing can never fail
  because Pasdiu is down.
- `PASDIU_API_URL` and the list of synced campaigns are plain config. Unset
  → nothing is pushed and nothing else changes.
- `pasdiu_sync` is a new collection in a deny-all database: no rules
  change, but add it to the collection constants in `db.ts`.
- **Testing:** marketing's tests run offline against fake HTTP servers, so
  the sync is tested against a fake Pasdiu that records calls. Pasdiu's
  side is tested in its own suite with the partner API's emulator bypass.
  The two are only run together by hand, on the emulators, before the
  first deploy; write that run down as a checklist.

**The brief travels with the state.** The same hourly compare covers the
brief fields: a changed brand kit, campaign strategy or plan item changes
the hash and is pushed. In the other direction, when an item is sent back,
the sync reads its packet and writes the reviewer's note plus any
person-added brief lines into the plan doc's note, so whoever revises the
storyboard (a Claude session with the `plans` CLI today) starts from the
reviewer's own words.

**Volume.** Five brands means every active campaign's whole queue is on
the board, not one brand's. Measure it in phase 0 (items per week, and how
many sit in draft) before sizing the hourly compare.

**Before starting:** set the MTM org's limits to the agency values (`-1`)
with `grant-plan-prod.mjs`. Every deliverable leaves four task docs that
count against `taskLimit` for good (fact 6), so any finite task limit is
eventually reached and then blocks hand-made tasks in the org.

## Phase 5 — Decide in Pasdiu

**Pasdiu: store who holds each deliverable.** The queue needs a question
the database cannot answer today (fact 26). Have the existing
`rebuildStageSummary` also write `current: { stageId, kind, assigneeUid,
status }` on the deliverable (null when every stage is done). It is the
same kind of display cache as `stageSummary`, rebuilt by the same trigger,
and the tasks stay the authority. Add the composite index for
"active deliverables in this workspace whose current stage is mine".

**Pasdiu: a review queue.** A screen that lists every deliverable whose
current stage is a review stage assigned to me, with the latest version's
link and the brief beside it:

- Approve one; **select all and approve all**; send one back with a note
  (required).
- **Grouped by client, with a filter.** With five brands in one queue,
  "approve all" must be able to mean "all of Teremu's" as well as
  "everything", the way each brand's email has its own approve-all today.
- Approve writes the task status, which a manager may already do
  (fact 22). It does not call `approve`, so that route's problems (fact 4)
  stay out of the way and are fixed on their own schedule (D7).
- **Send-back is one new route**, `POST deliverables/:id/send-back`, because
  it must change several tasks together: the stage named by the review
  stage's `sendBackTo` goes to `revisions`, every stage between goes back to
  `backlog`, the review stage goes back to `backlog`, and the note is added,
  all in one transaction. Allowed for a manager or the review task's
  assignee. With no `sendBackTo` it marks the review stage `revisions`, as
  the client route does today.
- Both locales, rules tests for the non-manager cases, and a look at what a
  contractor assigned a review stage should be allowed to do.
- This is product work any studio would use, not an MTM special.

**Marketing: take decisions back by polling.** The hourly run asks Pasdiu
(one `lookup` call per 50) about every item a person is holding: drafts
waiting on Storyboard, and items with posts not yet live (pending ones, and
approved ones still waiting for their slot, which can still be sent back).

**The order inside the hourly run matters:** read decisions from Pasdiu and
apply them; then expire and publish as today; then push state to Pasdiu.
Pushing first would tell Pasdiu "still in review" about an item approved
there minutes ago. A decision made up to the hour before a slot still
lands in time, since a post has three hours of grace after its slot. Posts only
need approving before their slot, so an hour's delay costs nothing, and
this avoids building webhooks for one consumer.

- **Storyboard `done`** (on an item whose plan is still `draft`) → set the
  plan item `ready`, so the next render picks it up. If the item does not
  validate (`definePlanItem`), leave it `draft` and set Storyboard
  `blocked` with the validation error as the reason. This is the
  stage-ownership rule ("Who owns what") for the first stage, and it is
  what removes `npm run plans -- status … ready` from the weekly routine.
- Review `approved` → approve every pending post of the item.
  Storyboard `revisions` (what a send-back produces) → reject every pending
  or approved post of the item, with the newest unresolved note as
  `rejectedReason`. `rejectPost` then
  drafts the plan doc (fact 21) and phase 4 shows Storyboard `revisions`.
- Move the guards into the lifecycle functions: `approvePost` /
  `rejectPost` return without acting unless `canApprove` / `canReject`
  (fact 11). Handle the `"expired"` result: Review goes back to `backlog`
  with "approved after its slot passed".
- Record the decision's `source` (`email` | `pasdiu` | `cli`). The first
  decision wins; a later one from another source is ignored and the sync
  puts Pasdiu back in line.
- While the email digests still go out (D9), an email approval of every
  channel shows as Review `approved` within the
  hour, and one channel alone does not.
- Which brands take decisions from Pasdiu is a list in marketing's config,
  so one brand can be switched back to email alone if something goes wrong.
- Update marketing's CLAUDE.md: a second sanctioned approval path.

## Stop and look (D4)

Three or four weekly cycles with all five brands. Keep a short log:

- Minutes spent reviewing per week, against the email.
- How often you still reached for the CLI or the email, and for what.
- Whether a send-back was easier to follow as one deliverable with a thread.
- The list of Pasdiu bugs and gaps found. A long list is a good result:
  finding them is half the point.

If yes: switch the digests off and go on to phase 6. If no: say what was
missing; it may be a Pasdiu gap worth fixing rather than a reason to stop.

## Phase 6 — Campaign creation

Today a campaign is started from a terminal in the marketing repo
(fact 28). The aim: ask for a campaign in Pasdiu, get several proposals
grounded in what has already been made and how it did, pick one, and get a
drafted content plan to review. This is a direction with its main choices
made, not a finished design; write the detailed design when phase 5 is in
use.

**The shape**

- **A campaign is a project.** Its brief shows what the campaign holds:
  strategy, audience, tone, language, channels, weight, whether it ends or
  runs on. Marketing's database owns it (D13); the project shows a copy.
- **Asking for one** is creating a "Campaign request" in the brand's
  client: one line of direction, or nothing ("propose what comes next").
- **Proposals are deliverables** (D12), three by default, made by a machine
  stage. Each carries its angle, who it is for, why now, what past work it
  builds on, its cadence, a few sample posts and a rough cost. They land in
  the review queue. **Approving one picks it**; the sync cancels the others.
  Sending one back with a note asks for another round with that direction.
- **The chosen proposal becomes the campaign at once.** Marketing validates
  it and writes it to `campaigns/`; it is usable by the next run, with no
  merge and no deploy. A snapshot goes to GitHub and its link is put on the
  project, so "see exactly what was created" is still one click.
- A second machine stage then drafts its content plan: the plan items, each
  a content deliverable at Storyboard, created as one batch. From there
  phases 4 and 5 apply unchanged.

As a workflow, using phase 2: `Proposals (machine) → Choose (Luis) →
Content plan (machine) → Review plan (Luis)`.

**What the proposer is told.** The proposals are only as good as its
packet (see "The brief"), so this list is the heart of the phase:

- The brand: product guide, voice, guardrails (git).
- Every earlier campaign of the brand: its brief, what it posted, whether
  it is still running.
- What worked: the weekly report's eight-week tables by kind and tag, and
  the best and worst posts with their numbers (fact 29). The analytics stay
  in marketing; their conclusions travel as brief lines.
- The calendar: audience moments and dates (fact 29), once that exists.
- Luis's direction line, and the notes from any proposal he sent back.

**Campaigns that end and campaigns that run on.** Cadence differs per
campaign, so it belongs to the project:

- *Fixed:* a set number of items; the campaign pauses when they are used
  (today's behaviour).
- *Ongoing:* no fixed plan. The Content plan stage repeats each period and
  drafts that period's items from new input. The RSS news campaign is the
  first of these: each run reads the feed, drafts items pinned to a date,
  and an item that misses its date is dropped (fact 29).
- A Pasdiu package ("this many of this type per period", fact 30) is the
  natural place for an ongoing campaign's quota. It has no weekly period
  yet; add one if a campaign needs it.

**What changes in marketing**

- **Campaigns as data.** A `campaigns/` collection, validated by the same
  `campaignSchema` on every write and every read (the way `plans/` already
  is), and combined at load time with the brand kit from git. A document
  that fails validation is skipped and logged loudly; it never stops a run.
- **Both sources are read.** The campaigns already in git keep working
  untouched. One loader in `db.ts` returns git campaigns plus database
  campaigns; everything that imports the campaign list from `@mtm/brands`
  today goes through it. An id that exists in both is an error, not a
  silent override. A git campaign moves to the database only when someone
  chooses to move it.
- **Operating switches become data too** for database campaigns: pausing,
  resuming and changing the weight no longer need a deploy. A small
  `campaigns` CLI (in the mould of `plans`) covers them until Pasdiu does.
- **The planner gets built** (fact 28), as two jobs behind `llm.ts`: draft
  proposals, draft a content plan. The hourly sync starts one when a
  machine stage of a campaign workflow is waiting, and writes the result
  back as deliverables and brief fields. The content plan goes straight
  into `plans/` as drafts.
- **What is given up:** the compile-time check a TypeScript campaign file
  gets, and review by diff. Schema validation replaces the first; picking
  the proposal and reviewing its plan in Pasdiu replace the second.
- **Brand identity and guardrails stay in git**, reviewed as diffs. A
  campaign cannot override a guardrail; the loader takes them from the
  brand, never from the campaign document.

**The GitHub snapshot: a record, not the source**

- When a campaign is created or its brief changes, marketing commits the
  campaign as a data file to a **`campaign-records` branch** of the
  marketing repo (one file per campaign, overwritten on change, so the
  file's history is the campaign's history). The link to that file is put
  on the Pasdiu project (`external.url`).
- It is never read back. Nothing loads campaigns from that branch, and it
  is not part of any build or deploy. It is listed in "Who owns what" as a
  copy, and the file itself starts with a line saying the database is the
  source.
- A failed snapshot does not block the campaign: it is retried on the next
  hourly run and shows on the project as "record not written yet".
- Uses `commitFiles` in `helpers/github.ts` in its direct-commit mode
  against that branch. Overwriting a file needs its existing `sha` from
  GitHub's contents API; check `commitFiles` handles that and extend it if
  not.

**The credential**

- The function authenticates with a fine-grained personal access token.
  Today's `BLOG_GITHUB_TOKEN` covers only the website repos.
- **Use a second token, for the marketing repo only**, in its own secret
  (`CAMPAIGN_GITHUB_TOKEN`), with Contents read + write on
  `cto-mtm/mtmcya-marketing` and nothing else (no pull-request permission
  is needed). `github.ts` takes the token as a parameter instead of reading
  one env var.
- Bind the secret to the function that writes the snapshot. The blog token
  is bound only to `generateBlog` today (`BLOG_SECRETS` in
  `helpers/secrets.ts`).
- Fine-grained tokens expire. Note the date where the other renewals are
  tracked; an expired token shows as "record not written yet", with the
  reason, and campaigns keep working.

**One safeguard, Luis's to set up**

- **Protect `main` on the marketing repo.** A fine-grained token cannot be
  limited to one branch, so branch protection is what guarantees the
  snapshot token can never change the pipeline's code. The snapshot path
  hard-codes the `campaign-records` branch, with a test.

**The path to handing it over**

| Step | Who asks | Who picks | Who reviews the plan and the posts |
|---|---|---|---|
| Now | Luis, in a terminal | — | Luis, by email |
| After this phase | Luis, in Pasdiu | Luis | Luis |
| Delegated | The hire | The hire | Luis, or the hire |
| Automated | The machine, when a campaign is running low | A rule, or the machine | Nobody, for campaigns that have earned `requireApproval: false` |

Each row is a change of assignee on a stage, plus one switch per campaign
for the last. Nothing has to be rebuilt to move down the table.

**Not decided here:** how pausing a campaign or changing its weight is done
from Pasdiu (the CLI covers it meanwhile); whether an existing git campaign
is ever moved to the database; how a proposal's cost is estimated; whether the
proposer may suggest retiring a running campaign; how many ongoing
campaigns a brand's weekly slots can carry (`weight` shares them today).

## Phase 7 — Tighten the loop

The biggest process gain left: today a sent-back item waits for Sunday's
render and the following week's review (fact 23). With the board in place
the hourly run can close that gap:

- A ready motion item with no render of its current version → start the
  render job for that one item now, not on Sunday.
- A slot emptied by a send-back, with a fresh render available → run
  `generate` for that brand so the slot is refilled this week, and Review
  opens again on the same deliverable as version 2.

To design after the stop-and-look, and only after reading `generate`'s slot
rules (`SLOT_RENDER_CUTOFF_MS`, the retry attempts) and the render job's
cost guard (`--max-retries 0`); neither was checked for this.

## Phase 8 — API keys, then the MCP server

For software MTM does not run: a customer's script or agent. Not started
until someone needs it.

**Keys**

- Functions-only `apiKeys/{sha256(key)}` →
  `{ orgId, memberId, prefix, scope, createdAt, lastUsedAt, revokedAt }`.
  The key is `pdk_` + 32 random bytes, shown once. A key resolves to the
  same *principal* phase 1 defined, so every route already works.
- Scopes: `read`, `write`, `approve`. Approving on a client's behalf and
  flipping `clientVisible` need `approve`, so a leaked ordinary key cannot
  do either.
- Rate limit per key with a per-minute counter doc that has a TTL (the
  `mailQuota` pattern). Update `lastUsedAt` at most once an hour.
- Disabling a service member revokes its keys.
- Routes (in `api`, manager, people only): create/list/disable service
  members, create/revoke keys. UI: a Settings card "Integrations" showing
  each service, who created it, last used, with create / show-once / revoke.
- Tests: revoked key → 401; another org's key → 403; a `read` key on a
  write route → 403.

**MCP server**

A bet on "products an AI can operate", built on the machine API plus the
read routes it needs (list projects, deliverables, tasks, pipeline).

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

## Phase 9 — Parked until someone asks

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

**Blog as a second workflow** (once phase 2 exists)

- `Draft → PR review → Merged → Live`: marketing has no "merged" signal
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
- **`motion-render` after the hybrid test:** phases 4 to 7 give it a Render
  task on a deliverable that exists before it runs, but marketing's queue
  still tells it what to render. Making it a true rig means it asks Pasdiu
  for its ready tasks instead; that is the step that proves the rig design
  for a customer's machine.

## Existing issues found while planning (worth fixing regardless)

- Batch create does not check that `projectId` / `subGroupId` belong to the
  org (in phase 3).
- `approve` and `bulk-approve` have no status guard and do not decrement
  `activeDeliverables`; `bulk-approve` writes the deliverable and its task
  separately. No phase depends on these routes any more (fact 22); fix them
  on their own (D7).
- Stage tasks are counted against `taskLimit` by the nightly reconcile but
  not when they are created (fact 6), so the counter jumps overnight and a
  workspace can be over its limit without ever having been refused. Decide
  whether stage tasks count at all, then make both paths agree.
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
merge detection; how many items a week each brand produces (how fast task
docs pile up); how often an item's channels land in different weeks
(phase 0 measures it); how the render job writes `render` to the plan doc
and whether it can be started for one item; `generate`'s slot rules for a
mid-week refill (phase 7); whether the app has any screen today that lists
"stages assigned to me"; whether MTM has a workspace in production Pasdiu
today; whether the app has a screen where a manager can set a stage task's
status and add a note in one go (phase 0 finds out); whether `meta`
values have any size limit (none was found in the shared schemas), which
sets how much a packet can carry; what Analytics and the capacity view
assume about a single workflow; everything in phase 6 beyond the facts it
cites: how many places in marketing import the campaign list (the loader's real cost), whether `commitFiles` can overwrite a file that already exists, whether `main` on the marketing repo is protected today, what the RSS
news campaign looks like so far, and whether three proposals per request is
affordable; the rules-test suite's current contents; every consumer of `teamMembers` that the roster split touches;
whether any other code path sets `deliverableLimit` on a plan change.

## Not in this plan

OAuth and a developer portal; a Zapier/Make app; metered API billing; moving
existing human flows from rules to the API; any change to how marketing
generates, schedules or publishes before phase 6; moving the plan queue
itself into Pasdiu (marketing still renders, schedules and publishes
throughout); metrics, the weekly report and the dashboard, which stay in
mtmcya-marketing.
