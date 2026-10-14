// Per-profile seed tests. For each demo profile this seeds the Firestore + Auth
// emulators via seedDemoProfile(), then INDEPENDENTLY recomputes every headline
// number from Firestore the way the app does — count() aggregations for
// Analytics, status∈DONE_STATUSES for the Ledger, period-bounded delivered +
// all-active for the PackageQuota widget, and the hero deliverable's unresolved
// notes + approval state — and asserts the manifest matches. The manifest is a
// promise to the demo; this proves the app will render exactly those values.
//
// Also pins the backward-compat invariants: aurora-studio reproduces o_pasdiu /
// o_northlight with u_editor a contractor in BOTH (the multi-tenant scenario).
import { describe, it, expect, beforeAll } from "vitest";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
// helpers.ts initializes the Admin SDK against the emulators (import for side effect).
import { clearFirestore, PROJECT } from "./helpers.js";
// The status SETS come from the seed module, not a local copy: they have to
// stay in lockstep with app/src/lib/status.ts, and a third copy here would let
// the real ones drift while this suite stayed green. The recomputations below
// are deliberately still independent — it's the queries that must be rederived,
// not the constants they filter on.
import {
  seedDemoProfile,
  PROFILE_NAMES,
  ACTIVE_STATUSES,
  DONE_STATUSES,
  type SeedManifest,
} from "../seed/core.mjs";

// A fixed anchor so the whole suite is deterministic across runs.
const NOW = Date.UTC(2026, 9, 14, 7, 36);

const db = getFirestore();
const auth = getAuth();

// Seed every profile ONCE into one shared emulator (profiles are namespaced by
// workspace id, so they don't collide), then assert against the live data.
const manifests: Record<string, SeedManifest> = {};

beforeAll(async () => {
  await clearFirestore();
  for (const profile of PROFILE_NAMES) {
    manifests[profile] = await seedDemoProfile({ db, auth, profile, now: NOW });
  }
}, 60_000);

// ── Firestore recomputations (mirror the app) ───────────────────────────────
async function tasksOfOrg(orgId: string) {
  const snap = await db.collection("tasks").where("orgId", "==", orgId).get();
  return snap.docs.map((d) => d.data());
}

async function ledgerCount(orgId: string): Promise<number> {
  const snap = await db
    .collection("tasks")
    .where("orgId", "==", orgId)
    .where("status", "in", DONE_STATUSES)
    .get();
  return snap.size;
}

async function workloadOf(orgId: string): Promise<Record<string, number>> {
  const tasks = await tasksOfOrg(orgId);
  const out: Record<string, number> = {};
  for (const t of tasks) {
    if (ACTIVE_STATUSES.includes(t.status) && t.assigneeUid) {
      out[t.assigneeUid] = (out[t.assigneeUid] ?? 0) + 1;
    }
  }
  return out;
}

async function tasksByClientOf(orgId: string): Promise<Record<string, number>> {
  const tasks = await tasksOfOrg(orgId);
  const out: Record<string, number> = {};
  for (const t of tasks) out[t.clientId] = (out[t.clientId] ?? 0) + 1;
  return out;
}

async function countColl(coll: string, orgId: string): Promise<number> {
  const snap = await db.collection(coll).where("orgId", "==", orgId).get();
  return snap.size;
}

// Mirrors PackageQuota.vue currentPeriodBounds against the SAME NOW. A package
// with no startsOn anchors at the first of the current month, as the widget
// does — not at NOW, which would open the window today and count nothing.
const MONTH_START = Date.UTC(new Date(NOW).getUTCFullYear(), new Date(NOW).getUTCMonth(), 1);

function periodBounds(period: string, startsOnMs: number) {
  if (period === "once") return { start: 0, end: NOW + 365 * 86_400_000 };
  const months = period === "month" ? 1 : 3;
  const windowMs = months * 30 * 86_400_000;
  let start = startsOnMs;
  while (start + windowMs < NOW) start += windowMs;
  return { start, end: start + windowMs };
}

// delivered-in-period + all-active, per the widget's two count queries.
async function quotaUsage(orgId: string, projectId: string, typeId: string, period: string, startsOnMs: number) {
  const bounds = periodBounds(period, startsOnMs);
  const [deliveredSnap, activeSnap] = await Promise.all([
    db.collection("deliverables")
      .where("orgId", "==", orgId).where("projectId", "==", projectId)
      .where("typeId", "==", typeId).where("status", "==", "delivered").get(),
    db.collection("deliverables")
      .where("orgId", "==", orgId).where("projectId", "==", projectId)
      .where("typeId", "==", typeId).where("status", "==", "active").get(),
  ]);
  const delivered = deliveredSnap.docs.filter((d) => {
    const at = (d.get("deliveredAt") as FirebaseFirestore.Timestamp | null)?.toMillis() ?? 0;
    return at >= bounds.start && at <= bounds.end;
  }).length;
  return { delivered, inProgress: activeSnap.size };
}

// ── Shared assertions, per profile ──────────────────────────────────────────
describe.each(PROFILE_NAMES)("profile %s", (profile) => {
  function mf() {
    return manifests[profile];
  }

  it("seeds the primary workspace org doc", async () => {
    const m = mf();
    const org = await db.doc(`orgs/${m.workspace.id}`).get();
    expect(org.exists).toBe(true);
    expect(org.get("name")).toBe(m.workspace.name);
  });

  it("creates a login account per advertised role with a working email", async () => {
    const m = mf();
    for (const [, login] of Object.entries(m.logins)) {
      const user = await auth.getUserByEmail(login.email);
      expect(user.emailVerified).toBe(true);
    }
  });

  it("usage counters match the seeded reality (seats exclude clients)", async () => {
    const m = mf();
    const usage = (await db.doc(`orgs/${m.workspace.id}/usage/current`).get()).data()!;
    // Recompute seats = non-client members.
    const members = await db.collection(`orgs/${m.workspace.id}/members`).get();
    const seats = members.docs.filter((d) => d.get("role") !== "client").length;
    expect(usage.seats).toBe(seats);
    expect(usage.activeClients).toBe(await countColl("clients", m.workspace.id));
    // activeTasks counts every task doc of the org (standalone + stage-tasks).
    const tasks = await tasksOfOrg(m.workspace.id);
    expect(usage.activeTasks).toBe(tasks.length);
  });

  it("hero deliverable: open comment count + approval state match the manifest", async () => {
    const m = mf();
    expect(m.hero).not.toBeNull();
    const hero = m.hero!;
    const del = await db.doc(`deliverables/${hero.id}`).get();
    expect(del.exists).toBe(true);
    expect(del.get("name")).toBe(hero.name);

    // Open comments = unresolved notes on the deliverable.
    const notes = await db.collection(`deliverables/${hero.id}/notes`).get();
    const open = notes.docs.filter((n) => n.get("resolved") === false).length;
    expect(open).toBe(hero.openCommentCount);
    expect(hero.openCommentCount).toBeGreaterThan(0); // it's mid-review

    // Approval state: in_review (not yet approved/delivered).
    const approved = del.get("status") === "delivered" || !!del.get("approvedBy");
    expect(approved ? "approved" : "in_review").toBe(hero.approvalState);
    expect(hero.approvalState).toBe("in_review");

    // Stage count = number of stage-task docs for the hero.
    const stageTasks = await db.collection("tasks").where("deliverableId", "==", hero.id).get();
    expect(stageTasks.size).toBe(hero.stageCount);
  });

  it("package quota numbers match the widget's period-bounded computation", async () => {
    const m = mf();
    for (const pkg of m.packages) {
      const pkgDoc = (await db.doc(`packages/${pkg.id}`).get()).data()!;
      const startsOnMs =
        (pkgDoc.startsOn as FirebaseFirestore.Timestamp | null)?.toMillis() ?? MONTH_START;
      for (const line of pkg.lines) {
        const got = await quotaUsage(m.workspace.id, pkg.projectId, line.typeId, line.period, startsOnMs);
        expect({ typeId: line.typeId, ...got }).toEqual({
          typeId: line.typeId,
          delivered: line.delivered,
          inProgress: line.inProgress,
        });
        expect(line.used).toBe(line.delivered + line.inProgress);
      }
    }
  });

  it("analytics headline numbers match Firestore", async () => {
    const m = mf();
    expect(m.analytics.clients).toBe(await countColl("clients", m.workspace.id));
    expect(m.analytics.projects).toBe(await countColl("projects", m.workspace.id));
    const tasks = await tasksOfOrg(m.workspace.id);
    expect(m.analytics.tasks).toBe(tasks.length);
    expect(m.analytics.completedTasks).toBe(await ledgerCount(m.workspace.id));
    expect(m.analytics.workloadByUid).toEqual(await workloadOf(m.workspace.id));
    expect(m.analytics.tasksByClient).toEqual(await tasksByClientOf(m.workspace.id));
  });

  it("every deliverable's stageSummary mirrors its stage-task docs (no drift)", async () => {
    const m = mf();
    const dels = await db.collection("deliverables").where("orgId", "==", m.workspace.id).get();
    for (const del of dels.docs) {
      const summary = (del.get("stageSummary") as Array<Record<string, unknown>>) ?? [];
      const stageTasks = await db.collection("tasks").where("deliverableId", "==", del.id).get();
      expect(summary.length).toBe(stageTasks.size);
      const taskStatusById = new Map(stageTasks.docs.map((t) => [t.id, t.get("status")]));
      for (const entry of summary) {
        expect(taskStatusById.get(entry.taskId as string)).toBe(entry.status);
      }
    }
  });

  // Each deliverable's dates have to make sense on their own timeline: the
  // Ledger sorts on completedAt and Analytics buckets on it, so a stage-task
  // that reports finishing before its deliverable existed, after the
  // deliverable shipped, or in the future puts a row in the wrong place.
  it("every deliverable's dates are internally consistent", async () => {
    const m = mf();
    const dels = await db.collection("deliverables").where("orgId", "==", m.workspace.id).get();
    for (const del of dels.docs) {
      const createdAt = (del.get("createdAt") as FirebaseFirestore.Timestamp).toMillis();
      const deliveredAt =
        (del.get("deliveredAt") as FirebaseFirestore.Timestamp | null)?.toMillis() ?? null;
      const where = `${m.workspace.id}/${del.id}`;
      if (deliveredAt !== null) expect(deliveredAt, `${where} deliveredAt`).toBeGreaterThan(createdAt);

      const stageTasks = await db.collection("tasks").where("deliverableId", "==", del.id).get();
      for (const t of stageTasks.docs) {
        const completedAt =
          (t.get("completedAt") as FirebaseFirestore.Timestamp | null)?.toMillis() ?? null;
        // completedAt is set exactly for the stages the Ledger counts as done.
        expect(completedAt !== null, `${where} ${t.id} completedAt presence`).toBe(
          DONE_STATUSES.includes(t.get("status") as string),
        );
        if (completedAt === null) continue;
        expect(completedAt, `${where} ${t.id} vs createdAt`).toBeGreaterThan(createdAt);
        expect(completedAt, `${where} ${t.id} in the future`).toBeLessThanOrEqual(NOW);
        if (deliveredAt !== null) {
          expect(completedAt, `${where} ${t.id} after delivery`).toBeLessThanOrEqual(deliveredAt);
        }
      }
    }
  });

  it("media + brief links are on fictional hosts (no real Drive/Dropbox/Frame.io)", async () => {
    const m = mf();
    const banned = /drive\.google|dropbox\.com|frame\.io/i;
    const dels = await db.collection("deliverables").where("orgId", "==", m.workspace.id).get();
    for (const del of dels.docs) {
      const url = del.get("latestVersionUrl") as string;
      if (url) expect(url).not.toMatch(banned);
    }
    const projects = await db.collection("projects").where("orgId", "==", m.workspace.id).get();
    for (const p of projects.docs) {
      const brief = (p.get("brief") as { brandGuidelinesUrl?: string; sopUrl?: string }) ?? {};
      if (brief.brandGuidelinesUrl) expect(brief.brandGuidelinesUrl).not.toMatch(banned);
      if (brief.sopUrl) expect(brief.sopUrl).not.toMatch(banned);
    }
  });

  // PortalDeliverablePage gates "Watch the latest cut" on latestVersionUrl, so
  // a deliverable that advertises a version label without a URL demos as a cut
  // the client cannot open. Same for the latest version doc behind it.
  it("anything advertising a version has a watchable latest cut", async () => {
    const m = mf();
    const dels = await db.collection("deliverables").where("orgId", "==", m.workspace.id).get();
    for (const del of dels.docs) {
      const label = del.get("latestVersionLabel") as string;
      if (!label) continue;
      expect(del.get("latestVersionUrl"), `deliverables/${del.id} ${label}`).toBeTruthy();
      const latest = await db.doc(`deliverables/${del.id}/versions/${label}`).get();
      expect(latest.get("mediaUrl"), `deliverables/${del.id}/versions/${label}`).toBeTruthy();
    }
    // Standalone tasks keep superseded cuts blank on purpose; only the latest
    // one has to be playable.
    const tasks = await db.collection("tasks").where("orgId", "==", m.workspace.id).get();
    for (const t of tasks.docs) {
      const versions = await db.collection(`tasks/${t.id}/versions`).get();
      if (versions.empty) continue;
      // Version ids are v1, v2, … — sort numerically, not as strings.
      const latest = versions.docs.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).at(-1)!;
      expect(latest.get("mediaUrl"), `tasks/${t.id}/versions/${latest.id}`).toBeTruthy();
    }
  });
});

// ── Backward-compat: the multi-tenant scenario the e2e tests depend on ───────
describe("aurora-studio preserves the multi-tenant scenario", () => {
  it("seeds o_pasdiu (studio) and o_northlight (free)", async () => {
    const pasdiu = await db.doc("orgs/o_pasdiu").get();
    const north = await db.doc("orgs/o_northlight").get();
    expect(pasdiu.get("plan")).toBe("studio");
    expect(north.get("plan")).toBe("free");
  });

  it("u_editor is a contractor in BOTH orgs (drives the org switcher)", async () => {
    const inPasdiu = await db.doc("orgs/o_pasdiu/members/u_editor").get();
    const inNorth = await db.doc("orgs/o_northlight/members/u_editor").get();
    expect(inPasdiu.get("role")).toBe("contractor");
    expect(inNorth.get("role")).toBe("contractor");
  });

  it("northlight is at its 3-seat free limit on purpose", async () => {
    const members = await db.collection("orgs/o_northlight/members").get();
    const seats = members.docs.filter((d) => d.get("role") !== "client").length;
    expect(seats).toBe(3);
  });

  it("keeps the original fixed deliverable ids (del_1..del_5)", async () => {
    for (const id of ["del_1", "del_2", "del_3", "del_4", "del_5"]) {
      expect((await db.doc(`deliverables/${id}`).get()).exists).toBe(true);
    }
  });

  it("crew carry realistic names + crew titles (the touch-up)", async () => {
    const admin = await db.doc("orgs/o_pasdiu/members/u_admin").get();
    expect(admin.get("displayName")).toBe("Ava Moreno");
    expect(admin.get("title")).toBe("Studio Lead");
  });

  it("has 6+ weeks of completed history for the Ledger", async () => {
    const done = await ledgerCount("o_pasdiu");
    expect(done).toBeGreaterThan(25);
  });
});

// ── Determinism: same inputs → identical manifest ────────────────────────────
describe("determinism", () => {
  it("re-seeding a profile with the same now yields an identical manifest", async () => {
    const first = manifests["podcast-network"];
    const again = await seedDemoProfile({ db, auth, profile: "podcast-network", now: NOW });
    expect(again).toEqual(first);
  });

  it("a proxy (manager, in-person) approval exists across the profiles", async () => {
    // wedding-films records one: the couple approved at an in-studio viewing.
    const snap = await db.collection("deliverables").where("approvedVia", "==", "in_person").get();
    expect(snap.size).toBeGreaterThan(0);
  });
});

// Keep PROJECT referenced so the import isn't flagged unused in strict builds.
void PROJECT;
