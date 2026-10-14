# Demo profiles

The emulator seed is a set of deterministic **demo profiles** — self-contained,
realistic creative-studio workspaces you can seed into the Auth + Firestore
emulators and film or click through. Each profile returns a plain-JSON
**manifest** the demo uses to navigate and to place callouts on live values.

The data lives in a side-effect-free module under
[`firebase/functions/seed/`](../firebase/functions/seed); `seed.mjs` is a thin
CLI wrapper over it. The same `seedDemoProfile()` function is what the CLI, the
marketing demo recorder, and the Vitest suite all call — so there is exactly
one definition of each profile, and it can't drift from the app.

## The profiles

| Profile | Workspace(s) | Story |
| --- | --- | --- |
| `aurora-studio` *(default)* | **Pasdiu Studio** (`o_pasdiu`, Studio plan) + **Northlight Post** (`o_northlight`, Free plan, at its seat limit) | The original multi-tenant dev dataset — a film/ad studio and a second post house — with realistic names, crew titles, fictional review links, and 6–8 weeks of completed history. `editor@pasdiu.test` (`u_editor`) is a contractor in **both** workspaces (drives the org switcher). |
| `wedding-films` | **Evergreen Wedding Films** (`o_wedding`) | A two-person wedding & event studio. Clients are couples; each wedding yields a teaser, highlight film, full ceremony and social cut-downs. Shoot days are Recording Sessions; the Bly highlight is mid-review with the couple's timestamped comments. The Bly teaser is a **proxy** (in-person) approval. |
| `podcast-network` | **Waveform Podcast Network** (`o_podcast`) | Audio production on a **custom pipeline** `record → edit → mix → review → publish`. Shows are clients/projects, episodes are deliverables, audio cuts are versions. A "30 episodes / month" package shows real quota usage (24 delivered + 3 in flight this period). |
| `social-agency` | **Brightwave Social** (`o_social`, Agency plan) | A high-volume shop. Monthly campaign batches are sub-groups built in the Batch-Create-Wizard shape (~40 live deliverables this month across three clients, plus last month's delivered batch), round-robin'd across the crew so workload analytics has something to show. |

A single shared freelance editor — `editor@freelance.test`
(`u_freelance_editor`) — holds a seat in `o_wedding`, `o_podcast` and
`o_social`, so seeding several profiles (`--all`) gives that account a populated
org switcher, exactly like `u_editor` does within `aurora-studio`.

Every profile ships: crew with titles; clients with free portal users;
projects / sub-groups / deliverables / tasks moving through stages; versions
with threaded, resolvable feedback; attributed, timestamped approvals
(including one proxy approval, in `wedding-films`); one deliverable mid-review
with open comments (the **hero**); briefs; and weeks of completed work for
Analytics and the Export Ledger.

How far that history reaches back depends on the profile. A stage-task is
recorded as completed when its stage was **due** — the same schedule
`stageDueDates()` chains off the deliverable's anchor — so completed work
spreads across each deliverable's own timeline (about three weeks in
`podcast-network` and `social-agency`, which are driven entirely by
deliverables). `aurora-studio` and `wedding-films` reach back six-plus weeks
because they also seed standalone post-production tasks as history.

All names (people, studios, clients, brands) are **fictional**, and all media /
brief links point at clearly fictional hosts — never a real Drive, Dropbox or
Frame.io URL. Only shipped features are exercised.

## Seeding from the CLI

Run the emulators first (`cd firebase && npm run emulators`), then from
`firebase/` (or `firebase/functions/`):

```bash
npm run seed                                  # aurora-studio (default, backward-compatible)
npm run seed -- --profile wedding-films
npm run seed -- --profile podcast-network
npm run seed -- --profile social-agency
npm run seed -- --all                         # every profile, each its own workspace
npm run seed -- --profile podcast-network --locale es
npm run seed -- --profile wedding-films --timezone Europe/Madrid
```

Flags:

- `--profile <name>` — one of `aurora-studio`, `wedding-films`,
  `podcast-network`, `social-agency`. Default: `aurora-studio`.
- `--all` — seed every profile (each as its own workspace, one shared `now`).
- `--locale en|es` — localizes the seeded labels a viewer reads on screen:
  client meta and the batch sub-group names (English is the source). Crew role
  titles stay in English.
- `--timezone <IANA>` — stored on the manifest for display (default
  `America/New_York`). All dates are computed in UTC relative to `now`.

Every run prints the logins (password `pasdiu123`), the shared-editor uid, the
hero deliverable, and the full manifest as JSON under a `--- MANIFEST ---`
marker (the demo recorder reads that from stdout).

Seeding is **idempotent** per workspace: ids are fixed and namespaced by
workspace, and writes use `set()`, so re-running overwrites rather than
duplicating. The data is **deterministic**: a seeded PRNG and dates relative to
the injected `now` mean the same inputs always produce the same workspace and
the same manifest.

## Calling `seedDemoProfile` from outside the repo

The orchestrator has **no import-time side effects** — it never calls
`initializeApp`, never reads `process.env`, and takes the clock as an argument.
Pass it a live Admin-SDK `db`/`auth` (pointed wherever you like — emulator or a
throwaway project), a profile name, and an anchor instant.

**Import path:** `firebase/functions/seed/core.mjs`

**Signature:**

```ts
seedDemoProfile(args: {
  db: Firestore            // firebase-admin/firestore getFirestore()
  auth: Auth               // firebase-admin/auth getAuth()
  profile: string          // one of PROFILE_NAMES
  now?: Date | number      // anchor instant (default: Date.now())
  timezone?: string        // IANA tz, stored on the manifest (default America/New_York)
  locale?: 'en' | 'es'     // default 'en'
}): Promise<SeedManifest>

export const PROFILE_NAMES: string[]  // the registered profile names
```

**Example** (what the marketing demo recorder does — wipe isolated emulators,
then seed a profile against them):

```js
import admin from "firebase-admin";
import { seedDemoProfile } from "pasdiu-app/firebase/functions/seed/core.mjs";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
admin.initializeApp({ projectId: "demo-app" });

const manifest = await seedDemoProfile({
  db: admin.firestore(),
  auth: admin.auth(),
  profile: "wedding-films",
  now: Date.now(),
  locale: "en",
});

console.log(manifest.hero);     // { id, name, openCommentCount, approvalState, stageCount }
console.log(manifest.logins);   // { admin, contractor, client, ... }
```

> `@pasdiu/shared` must be built (`npm run build:shared`) — the seed imports
> workflow constants and scheduling math from it at runtime.

## The manifest shape

`seedDemoProfile` returns a plain-JSON manifest. Every number in it is one the
app independently recomputes on screen (the Vitest suite asserts exactly that),
so the demo can anchor callouts to live values.

```jsonc
{
  "profile": "wedding-films",
  "locale": "en",
  "timezone": "America/New_York",
  "workspace": { "id": "o_wedding", "name": "Evergreen Wedding Films" },
  "workspaces": [ { "id": "o_wedding", "name": "Evergreen Wedding Films" } ],
  "sharedEditorUid": "u_freelance_editor",   // the contractor spanning several orgs (or null)

  "logins": {                                 // one representative account per role
    "admin":      { "email": "owner@weddingfilms.test",   "password": "pasdiu123" },
    "contractor": { "email": "shooter@weddingfilms.test", "password": "pasdiu123" },
    "client":     { "email": "bly@weddingfilms.test",     "password": "pasdiu123" }
  },

  "hero": {                                   // the one deliverable mid-review
    "id": "del_bly_highlight",
    "name": "Bly — Highlight Film",
    "projectId": "p_bly",
    "openCommentCount": 3,                    // unresolved notes on it
    "approvalState": "in_review",             // "in_review" | "approved"
    "stageCount": 5                           // its stage-task count
  },

  "packages": [                               // one per seeded package
    {
      "id": "pkg_bly",
      "name": "Bly — Signature Collection",
      "projectId": "p_bly",
      "lines": [                              // numbers mirror the PackageQuota widget
        { "typeId": "dt_wed_teaser", "quota": 1, "period": "once",
          "delivered": 1, "inProgress": 0, "used": 1 }
        // …
      ]
    }
  ],

  "analytics": {                              // the headline Analytics / Ledger numbers
    "clients": 2,
    "projects": 2,
    "tasks": 35,                              // every task doc (standalone + stage-tasks)
    "completedTasks": 21,                     // the Ledger's row count (done/approved/delivered)
    "workloadByUid": { "u_freelance_editor": 14 },   // open tasks per assignee
    "tasksByClient": { "c_bly": 25, "c_renteria": 10 }
  }
}
```

Field notes:

- **`packages[].lines[]`** — `delivered` is deliverables of that type delivered
  **within the current period window** (anchored at the package's `startsOn`),
  `inProgress` is all **active** ones of that type, and `used = delivered +
  inProgress`. This matches `PackageQuota.vue`'s two `count()` queries exactly,
  so the quota bar on screen reads the same numbers.
- **`analytics.completedTasks`** uses the Ledger's rule — `status ∈ {done,
  approved, delivered}` — so it equals the Ledger's row count.
- **`analytics.workloadByUid`** counts non-terminal tasks (incl. deliverable
  stage-tasks) per assignee, as the Analytics workload chart does.
- **`hero.approvalState`** is `in_review` until the deliverable is approved /
  delivered; the hero is always `in_review` with `openCommentCount > 0`.

## Headline numbers per profile

Anchored at a fixed `now`, the profiles seed (approximately — exact numbers are
asserted in `firebase/functions/test/seed-profiles.test.ts`):

| Profile | Clients | Projects | Deliverables | Hero | Package highlight |
| --- | --- | --- | --- | --- | --- |
| `aurora-studio` | 2 (`o_pasdiu`) + 1 (`o_northlight`) | 3 + 1 | 4 + 1 | `del_2` — in review, 2 open comments | Summer Launch — Monthly (8 shorts / mo) |
| `wedding-films` | 2 couples | 2 | 6 | `del_bly_highlight` — in review, 3 open comments | Bly Signature Collection (teaser delivered) |
| `podcast-network` | 2 shows | 2 | 29 | `del_tf_ep26` — in review, 2 open comments | **30 episodes / month → 24 delivered + 3 in flight** |
| `social-agency` | 3 brands | 3 | 80 (40 active this month) | `del_c_lumen_m2_01` — in review, 2 open comments | Lumen — 20 Posts / Month |

## Adding a profile

1. Add `firebase/functions/seed/profiles/<name>.mjs` exporting
   `{ build({ clock, timezone, locale }) }` that returns a declarative spec
   (see `writeOrg` in `seed/core.mjs` for the accepted shape — orgs, members,
   clients, projects, sub-groups, tasks, deliverables with a per-stage plan,
   packages, sessions). The orchestrator handles all the Firestore writes and
   the manifest; a profile only describes **what** exists.

   Two things to know about a deliverable's stage plan: `stageStatuses` and
   `stageAssignees` are indexed by **active**-stage position, so a
   `skipStageIds` entry shifts everything after it, and their length must match
   the active stage count (`core.mjs` throws and names the deliverable if it
   doesn't). Leave either out and it's derived — statuses from the
   deliverable's own status, assignees from `defaultAssignee`. Dates are
   whole-day offsets from the injected `now`; set `dueInDays` and, for
   delivered work, `deliveredInDays`, and `core.mjs` derives `createdAt`, the
   per-stage due dates and the per-stage completion dates from them.
2. Register it in `firebase/functions/seed/profiles/index.mjs`.
3. The per-profile Vitest assertions in
   `firebase/functions/test/seed-profiles.test.ts` run against every registered
   profile automatically (`describe.each(PROFILE_NAMES)`).

## Testing

`firebase/functions/test/seed-profiles.test.ts` seeds each profile into the
emulators and **independently recomputes** every manifest number from Firestore
the way the app does — `count()`-style aggregations for Analytics, the Ledger's
status filter for completed work, the PackageQuota widget's period-bounded
delivered + all-active for quota, the hero's unresolved-note count and approval
state — then asserts the manifest matches. It also pins the backward-compat
invariants (`o_pasdiu`/`o_northlight`, `u_editor` in both) and determinism
(re-seeding with the same `now` yields an identical manifest).

Run it with the emulators the documented way:

```bash
cd firebase
firebase emulators:exec --only firestore,auth --project demo-app "npm --prefix functions test"
```
