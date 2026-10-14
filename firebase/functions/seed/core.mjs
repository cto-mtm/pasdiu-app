// seedDemoProfile — the one orchestrator. No import-time side effects: it
// takes a live `db`/`auth`, a `now` instant, a `timezone` and a `locale`, asks
// the named profile for a declarative SPEC, writes it in production-shaped
// documents, and returns a plain-JSON MANIFEST the demo uses to navigate and
// to place circles on live values.
//
// Writing lives HERE (once), so a profile only describes WHAT exists — crew,
// clients, projects, deliverables and their stage plan — never how a
// deliverable's stage-tasks or stageSummary are shaped. That projection is
// exactly what the batch endpoint and the onTaskWrite trigger produce in
// production, so the demo can't drift from the real app.
import { DEFAULT_PIPELINE_STAGES, stageDueDates, atDueHour } from "@pasdiu/shared";
import {
  ACTIVE_STATUSES,
  DAY_MS,
  HOUR_MS,
  PASSWORD,
  PLAN_BLOCKS,
  isDoneStatus,
  makeClock,
  makeWriter,
  upsertAuthUser,
} from "./lib.mjs";
import { PROFILES } from "./profiles/index.mjs";

export const PROFILE_NAMES = Object.keys(PROFILES);

// Re-exported so the Vitest suite recomputes the Ledger's and the workload
// chart's filters from the SAME constants the manifest math uses — a second
// copy in the test would let the real set drift without failing anything.
export { ACTIVE_STATUSES, DONE_STATUSES } from "./lib.mjs";

/**
 * @param {object} args
 * @param {FirebaseFirestore.Firestore} args.db
 * @param {import("firebase-admin/auth").Auth} args.auth
 * @param {string} args.profile  one of PROFILE_NAMES
 * @param {Date|number} [args.now] anchor instant (default: Date.now())
 * @param {string} [args.timezone] IANA tz for display (stored on the manifest)
 * @param {"en"|"es"} [args.locale]
 * @returns {Promise<object>} the profile's manifest (plain JSON)
 */
export async function seedDemoProfile({ db, auth, profile, now, timezone, locale } = {}) {
  const name = profile ?? "aurora-studio";
  const def = PROFILES[name];
  if (!def) throw new Error(`unknown profile '${name}' (known: ${PROFILE_NAMES.join(", ")})`);

  const clock = makeClock(now ?? Date.now());
  const tz = timezone ?? "America/New_York";
  const loc = locale === "es" ? "es" : "en";

  // The profile returns a declarative spec: orgs, users, and nested content.
  const spec = def.build({ clock, timezone: tz, locale: loc });

  // 1. Auth users (identity) — idempotent upserts.
  for (const u of spec.users) {
    await upsertAuthUser(auth, u);
  }

  const writer = makeWriter(db);

  // 2. Identity docs (users/{uid}) — identity ONLY; role/clientId live on
  //    member docs, exactly as the app enforces.
  for (const u of spec.users) {
    writer.doc(`users/${u.uid}`, { displayName: u.name, email: u.email, createdAt: clock.now() });
  }

  // 3. Each org and its nested content.
  for (const org of spec.orgs) {
    writeOrg(writer, clock, org);
  }

  await writer.flush();

  // 4. Build the manifest from the SAME spec (not a re-read) so the numbers it
  //    advertises are the numbers that were written.
  return buildManifest({ name, spec, tz, loc, clock });
}

// ── Org writer ────────────────────────────────────────────────────────────────
function writeOrg(writer, clock, org) {
  const stages = org.pipeline ?? DEFAULT_PIPELINE_STAGES;
  const plan = PLAN_BLOCKS[org.plan ?? "studio"];

  writer.doc(`orgs/${org.id}`, {
    name: org.name,
    createdAt: clock.now(),
    ownerUid: org.ownerUid,
    ...plan,
    // A profile may pin explicit limits (e.g. aurora's deliberate free-plan
    // seat gate) without changing the plan tier.
    ...(org.billingOverride ?? {}),
    pipeline: { stages },
    defaultCapacityPointsPerDay: 10,
  });

  // Members (role/clientId/title are PER ORG).
  for (const m of org.members) {
    const member = {
      uid: m.uid,
      orgId: org.id,
      orgName: org.name,
      displayName: m.displayName,
      email: m.email,
      role: m.role,
      joinedAt: clock.now(),
      capacityPointsPerDay: m.role === "contractor" || m.role === "pm" ? 10 : 0,
    };
    if (m.clientId) member.clientId = m.clientId;
    if (m.title) member.title = m.title;
    writer.doc(`orgs/${org.id}/members/${m.uid}`, member);
  }

  // Clients, deliverable types, projects, sub-groups.
  for (const c of org.clients ?? []) {
    writer.doc(`clients/${c.id}`, { orgId: org.id, name: c.name, meta: c.meta ?? [] });
  }
  for (const dt of org.types ?? []) {
    writer.doc(`deliverableTypes/${dt.id}`, { orgId: org.id, name: dt.name, weight: dt.weight, order: dt.order });
  }
  for (const p of org.projects ?? []) {
    writer.doc(`projects/${p.id}`, {
      orgId: org.id,
      clientId: p.clientId,
      name: p.name,
      defaultView: p.defaultView ?? "kanban",
      brief: p.brief ?? { brandGuidelinesUrl: "", sopUrl: "", links: [], fields: [] },
      meta: p.meta ?? [],
    });
  }
  for (const sg of org.subGroups ?? []) {
    writer.doc(`subGroups/${sg.id}`, {
      orgId: org.id,
      projectId: sg.projectId,
      name: sg.name,
      order: sg.order,
      meta: sg.meta ?? [],
    });
  }

  // Standalone tasks.
  for (const t of org.tasks ?? []) {
    writeStandaloneTask(writer, clock, org, t);
  }

  // Deliverables (+ stage-tasks + stageSummary + versions + notes).
  for (const d of org.deliverables ?? []) {
    writeDeliverable(writer, clock, org, stages, d);
  }

  // Packages.
  for (const pkg of org.packages ?? []) {
    writer.doc(`packages/${pkg.id}`, {
      orgId: org.id,
      clientId: pkg.clientId,
      projectId: pkg.projectId,
      name: pkg.name,
      lines: pkg.lines,
      startsOn: pkg.startsOn ?? null,
      active: pkg.active ?? true,
    });
  }

  // Recording sessions.
  for (const ses of org.sessions ?? []) {
    writer.doc(`sessions/${ses.id}`, {
      orgId: org.id,
      clientId: ses.clientId,
      projectId: ses.projectId,
      name: ses.name,
      location: ses.location ?? "",
      date: ses.date ?? null,
      startsAt: ses.startsAt ?? null,
      endsAt: ses.endsAt ?? null,
      taskIds: ses.taskIds ?? [],
      notes: ses.notes ?? "",
      createdAt: clock.now(),
    });
  }

  // Usage counters — real counts derived from the spec, matching exactly what
  // reconcileOrg would recompute (seats exclude client reviewers; activeTasks
  // counts standalone tasks + every deliverable stage-task).
  writer.doc(`orgs/${org.id}/usage/current`, computeUsage(org, stages));
}

// ── Standalone task ──────────────────────────────────────────────────────────
function writeStandaloneTask(writer, clock, org, t) {
  const done = isDoneStatus(t.status);
  writer.doc(`tasks/${t.id}`, {
    orgId: org.id,
    title: t.title,
    description: t.description ?? `${t.title}. Cut, review, and iterate to approval.`,
    subGroupId: t.subGroupId,
    projectId: t.projectId,
    clientId: t.clientId,
    status: t.status,
    assigneeUid: t.assigneeUid,
    clientVisible: t.clientVisible ?? false,
    blockedReason: t.blockedReason ?? "",
    blockedAt: t.status === "blocked" ? clock.days(-2) : null,
    deliveryNote: t.deliveryNote ?? "",
    meta: t.meta ?? [],
    order: t.order ?? 0,
    dueAt: dueDay(clock, t.dueInDays ?? 0),
    createdAt: clock.days(t.createdInDays ?? -10),
    completedAt: done ? clock.days(t.completedInDays ?? t.dueInDays ?? -1) : null,
    deliverableId: "",
    stageId: "",
  });
  // Optional threaded, resolvable feedback on a standalone task.
  for (const [i, n] of (t.notes ?? []).entries()) {
    writer.doc(`tasks/${t.id}/notes/n${i + 1}`, {
      versionId: n.versionId ?? "",
      authorUid: n.authorUid,
      body: n.body,
      resolved: n.resolved ?? false,
      createdAt: clock.days(n.inDays ?? -1),
    });
  }
  for (let v = 1; v <= (t.versions ?? 0); v++) {
    writer.doc(`tasks/${t.id}/versions/v${v}`, {
      label: `v${v}`,
      note: v === t.versions ? "Latest cut for review." : "Superseded.",
      createdAt: clock.days(-(t.versions ?? 0) + v - 1),
      mediaUrl: v === t.versions ? t.mediaUrl ?? "" : "",
    });
  }
}

// ── Deliverable (with its stage-tasks + stageSummary) ─────────────────────────
// `stagePlan(d)` returns the per-stage status/assignee the deliverable
// instantiates — the single source of truth for the stage-task docs AND the
// stageSummary projection, so the two can't drift (the production invariant
// the onTaskWrite trigger maintains).
function stagesFor(stages, d) {
  const skip = new Set(d.skipStageIds ?? []);
  return stages.filter((s) => !skip.has(s.id));
}

// d.stageStatuses / d.stageAssignees: explicit values, indexed by ACTIVE-stage
// position (so a skipped stage shifts everything after it). A wrong-length
// array would read past the end and write `undefined` into stageSummary and
// the stage-task doc — which Firestore rejects, failing the whole 400-op chunk
// with an error that names a field, not the deliverable. Check it here and
// name the culprit. Absent arrays are derived from the deliverable's own
// status (delivered ⇒ all done) and its defaultAssignee.
function resolveStagePlan(active, d) {
  const statuses = d.stageStatuses ?? defaultStageStatuses(active.length, d.status);
  const assignees = d.stageAssignees ?? active.map(() => d.defaultAssignee);
  assertPerStage(d, active, "stageStatuses", statuses);
  assertPerStage(d, active, "stageAssignees", assignees);
  return { statuses, assignees };
}

function assertPerStage(d, active, field, values) {
  if (values.length === active.length) return;
  throw new Error(
    `deliverable '${d.id}': ${field} has ${values.length} entries but ${active.length} ` +
      `active stage(s) — ${active.map((s) => s.id).join(", ")}` +
      `${d.skipStageIds?.length ? ` (skipping ${d.skipStageIds.join(", ")})` : ""}`,
  );
}

function stagePlan(stages, d) {
  const active = stagesFor(stages, d);
  const due = stageDueDates(active, atDueHour(d._anchor), "end");
  const { statuses, assignees } = resolveStagePlan(active, d);
  return active.map((stage, si) => ({
    stage,
    si,
    status: statuses[si],
    assignee: assignees[si],
    dueAt: due[si],
  }));
}

function defaultStageStatuses(n, status) {
  if (status === "delivered") return Array(n).fill("done");
  // A mid-pipeline cadence: first ~half done, one in progress, rest backlog.
  const out = [];
  const doneCount = Math.max(1, Math.floor(n / 2));
  for (let i = 0; i < n; i++) {
    if (i < doneCount) out.push("done");
    else if (i === doneCount) out.push("in_progress");
    else out.push("backlog");
  }
  return out;
}

// A deliverable's `createdAt` can't fall after its own work. A profile places
// the deliverable on the calendar with `dueInDays`/`deliveredInDays` and
// usually leaves `createdInDays` at the default — but the stage due dates and
// the delivery both chain off the ANCHOR, not off that default, so a
// deliverable that shipped a while ago ends up "created" after it was
// delivered and after its stages were due. Take the earliest instant the
// deliverable is involved in and sit a day behind it. This only ever moves
// createdAt earlier, so a deliverable whose work is all still ahead of it
// keeps the profile's own date.
function createdAtOf(clock, d, plan) {
  const stated = clock.days(d.createdInDays ?? -14).getTime();
  const own = plan.map((p) => p.dueAt.getTime());
  if (d.status === "delivered") own.push(clock.days(d.deliveredInDays ?? -1).getTime());
  if (own.length === 0) return new Date(stated);
  return new Date(Math.min(stated, Math.min(...own) - DAY_MS));
}

// When a done stage-task finished. A stage completes when it was DUE — the
// production schedule stageDueDates() already chained off the deliverable's
// anchor — so each deliverable's history sits on its own timeline instead of
// every profile's completed work piling into one flat week. Two clamps keep it
// honest: nothing completes in the future, and nothing completes after the
// deliverable was delivered. Where a clamp bites, the done stages step back an
// hour each so the ladder keeps its order (the Ledger sorts on this field).
function completionLadder(clock, d, plan) {
  const cap =
    d.status === "delivered" ? clock.days(d.deliveredInDays ?? -1).getTime() : clock.baseMs;
  const done = plan.filter((p) => isDoneStatus(p.status));
  const at = new Map();
  done.forEach((p, i) => {
    const ceiling = cap - (done.length - 1 - i) * HOUR_MS;
    at.set(p.stage.id, new Date(Math.min(p.dueAt.getTime(), ceiling)));
  });
  return at;
}

function writeDeliverable(writer, clock, org, stages, d) {
  // Resolve the anchor instant now so stagePlan and the manifest agree.
  d._anchor = clock.days(d.dueInDays ?? 7);
  const plan = stagePlan(stages, d);
  const createdAt = createdAtOf(clock, d, plan);
  const completedAt = completionLadder(clock, d, plan);

  const stageSummary = plan.map(({ stage, status, assignee, dueAt }) => ({
    stageId: stage.id,
    name: stage.name,
    status,
    assigneeUid: assignee ?? "",
    assigneeName: org._nameOf?.(assignee) ?? "",
    dueAt,
    taskId: `${d.id}_${stage.id}`,
    clientVisible: stage.clientFacing === true && d.clientVisible === true,
  }));

  writer.doc(`deliverables/${d.id}`, {
    orgId: org.id,
    clientId: d.clientId,
    projectId: d.projectId,
    subGroupId: d.subGroupId,
    subGroupName: d.subGroupName,
    typeId: d.typeId,
    stages,
    stageSummary,
    name: d.name,
    status: d.status,
    priority: d.priority ?? "normal",
    clientVisible: d.clientVisible ?? false,
    latestVersionUrl: d.versions > 0 ? d.mediaUrl?.(d.versions) ?? "" : "",
    latestVersionLabel: d.versions > 0 ? `v${d.versions}` : "",
    order: d.order ?? 0,
    meta: d.meta ?? [],
    createdAt,
    deliveredAt: d.status === "delivered" ? clock.days(d.deliveredInDays ?? -1) : null,
    approvedBy: d.approvedBy ?? "",
    approvedVia: d.approvedVia ?? "",
    approvedAt: d.approvedBy ? clock.days(d.approvedInDays ?? -1) : null,
    approvalNote: d.approvalNote ?? "",
  });

  // Stage-tasks.
  for (const { stage, si, status, assignee, dueAt } of plan) {
    writer.doc(`tasks/${d.id}_${stage.id}`, {
      orgId: org.id,
      title: `${stage.name}: ${d.name}`,
      description: "",
      subGroupId: d.subGroupId,
      projectId: d.projectId,
      clientId: d.clientId,
      status,
      assigneeUid: assignee ?? "",
      clientVisible: stage.clientFacing === true && d.clientVisible === true,
      blockedReason: "",
      blockedAt: null,
      deliveryNote: "",
      meta: [],
      order: si,
      dueAt,
      createdAt,
      completedAt: completedAt.get(stage.id) ?? null,
      deliverableId: d.id,
      stageId: stage.id,
    });
  }

  // Versions (audio/video cuts).
  for (let v = 1; v <= (d.versions ?? 0); v++) {
    writer.doc(`deliverables/${d.id}/versions/v${v}`, {
      label: `v${v}`,
      note: v === d.versions ? "Latest version for review." : "Superseded.",
      createdAt: clock.days(-(d.versions ?? 0) + v - 1),
      mediaUrl: d.mediaUrl ? d.mediaUrl(v) : "",
    });
  }

  // Threaded, resolvable feedback — timestamped comments on the latest cut.
  for (const [i, n] of (d.notes ?? []).entries()) {
    writer.doc(`deliverables/${d.id}/notes/n${i + 1}`, {
      versionId: n.versionId ?? (d.versions ? `v${d.versions}` : ""),
      authorUid: n.authorUid,
      body: n.body,
      resolved: n.resolved ?? false,
      createdAt: clock.at(n.inDays ?? -1, n.atHour ?? 0),
    });
  }
}

// ── Usage counters ────────────────────────────────────────────────────────────
function computeUsage(org, stages) {
  const seats = org.members.filter((m) => m.role !== "client").length;
  const activeClients = (org.clients ?? []).length;
  const standaloneTasks = (org.tasks ?? []).length;
  const stageTasks = (org.deliverables ?? []).reduce((n, d) => n + stagesFor(stages, d).length, 0);
  const activeDeliverables = (org.deliverables ?? []).filter((d) => d.status === "active").length;
  return {
    seats,
    activeClients,
    activeTasks: standaloneTasks + stageTasks,
    activeDeliverables,
  };
}

// ── Manifest ────────────────────────────────────────────────────────────────
// Plain JSON. The demo reads this to navigate and to place circles on values —
// so every number here is one the app will independently recompute on screen.
function buildManifest({ name, spec, tz, loc, clock }) {
  const primary = spec.orgs.find((o) => o.id === spec.primaryOrgId) ?? spec.orgs[0];
  const stages = primary.pipeline ?? DEFAULT_PIPELINE_STAGES;

  // Logins per role (one representative account per role in the primary org).
  const logins = {};
  for (const m of primary.members) {
    if (!logins[m.role]) logins[m.role] = { email: m.email, password: PASSWORD };
  }

  // Hero deliverable: the one the profile marked `hero: true` (a mid-review
  // deliverable with open comments). Report its id, open-comment count and
  // approval state.
  const hero = (primary.deliverables ?? []).find((d) => d.hero);
  const heroManifest = hero
    ? {
        id: hero.id,
        name: hero.name,
        projectId: hero.projectId,
        openCommentCount: (hero.notes ?? []).filter((n) => !n.resolved).length,
        approvalState:
          hero.status === "delivered" ? "approved" : hero.approvedBy ? "approved" : "in_review",
        stageCount: stagesFor(stages, hero).length,
      }
    : null;

  // Package quota: the profile's packages. Each line's numbers mirror the
  // PackageQuota widget EXACTLY — `delivered` is deliverables of this type
  // DELIVERED within the current period window (anchored at startsOn), and
  // `inProgress` is all ACTIVE ones of this type (no period filter), so the
  // demo's circles match what the widget renders.
  const quota = (primary.packages ?? []).map((pkg) => ({
    id: pkg.id,
    name: pkg.name,
    projectId: pkg.projectId,
    lines: pkg.lines.map((line) => {
      const sameType = (primary.deliverables ?? []).filter(
        (d) => d.projectId === pkg.projectId && d.typeId === line.typeId,
      );
      const { start, end } = currentPeriodBounds(line.period, pkg.startsOn, clock);
      const delivered = sameType.filter((d) => {
        if (d.status !== "delivered") return false;
        const at = clock.days(d.deliveredInDays ?? -1).getTime();
        return at >= start && at <= end;
      }).length;
      const inProgress = sameType.filter((d) => d.status === "active").length;
      return { typeId: line.typeId, quota: line.quantity, period: line.period, delivered, inProgress, used: delivered + inProgress };
    }),
  }));

  // Headline analytics / ledger numbers (recomputed exactly as the app does).
  const analytics = computeAnalytics(primary, stages);

  return {
    profile: name,
    locale: loc,
    timezone: tz,
    workspace: { id: primary.id, name: primary.name },
    // Every workspace this profile seeds (for --all + the org switcher).
    workspaces: spec.orgs.map((o) => ({ id: o.id, name: o.name })),
    sharedEditorUid: spec.sharedEditorUid ?? null,
    logins,
    hero: heroManifest,
    packages: quota,
    analytics,
  };
}

// Mirrors app/src/stores/data/counters.ts + ledger.ts + AnalyticsPage.vue.
function computeAnalytics(org, stages) {
  const allTasks = [
    ...(org.tasks ?? []).map((t) => ({ status: t.status, clientId: t.clientId, assigneeUid: t.assigneeUid, completed: isDoneStatus(t.status) })),
    ...(org.deliverables ?? []).flatMap((d) =>
      stagePlanLite(stages, d).map((p) => ({ status: p.status, clientId: d.clientId, assigneeUid: p.assignee ?? "", completed: isDoneStatus(p.status) })),
    ),
  ];
  const activeStatuses = new Set(ACTIVE_STATUSES);
  const workloadByUid = {};
  const tasksByClient = {};
  for (const t of allTasks) {
    // An unassigned task is written with assigneeUid "" and belongs to nobody's
    // workload — the chart only ever queries real member uids, so counting it
    // here would advertise a bar the Analytics page never draws.
    if (activeStatuses.has(t.status) && t.assigneeUid) {
      workloadByUid[t.assigneeUid] = (workloadByUid[t.assigneeUid] ?? 0) + 1;
    }
    tasksByClient[t.clientId] = (tasksByClient[t.clientId] ?? 0) + 1;
  }
  return {
    clients: (org.clients ?? []).length,
    projects: (org.projects ?? []).length,
    tasks: allTasks.length,
    completedTasks: allTasks.filter((t) => t.completed).length, // the Ledger's row count
    workloadByUid,
    tasksByClient,
  };
}

// A statuses/assignees-only view of the stage plan for manifest math (no dates).
function stagePlanLite(stages, d) {
  const active = stagesFor(stages, d);
  const { statuses, assignees } = resolveStagePlan(active, d);
  return active.map((stage, si) => ({ status: statuses[si], assignee: assignees[si] }));
}

// ── small date utils ──────────────────────────────────────────────────────────
function dueDay(clock, n) {
  return atDueHour(clock.days(n));
}

// Mirrors PackageQuota.vue currentPeriodBounds(): find the period window
// containing `now`, anchored at startsOn, stepping in 30*months-day chunks.
// `once` means all-time. Returns {start,end} in ms.
function currentPeriodBounds(period, startsOn, clock) {
  const nowDate = clock.now();
  const now = nowDate.getTime();
  if (period === "once") {
    return { start: 0, end: now + 365 * DAY_MS };
  }
  // No startsOn → the widget anchors at the first of the current month, NOT at
  // `now` (which would start the window today and count nothing as delivered
  // in it). Everything in this module is UTC, as the due-date math in
  // @pasdiu/shared is, so this uses the UTC month; a viewer far enough west of
  // Greenwich can see the boundary land a day out, the same uncorrected drift
  // DUE_HOUR_UTC documents.
  const anchor = startsOn
    ? startsOn.getTime()
    : Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1);
  const months = period === "month" ? 1 : 3;
  const windowMs = months * 30 * DAY_MS;
  let start = anchor;
  while (start + windowMs < now) start += windowMs;
  return { start, end: start + windowMs };
}
