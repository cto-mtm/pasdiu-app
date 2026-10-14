// social-agency — a high-volume social content shop. Monthly campaign batches
// are sub-groups, each created in the Batch Create Wizard shape (~40
// deliverables a month across clients), several clients, and workload
// analytics with something to show (deliverables round-robin'd across the
// crew so the per-contractor bars differ).

const cut = (id, v) => `https://proof.brightwavesocial.studio/${id}/v${v}`;
const docUrl = (slug) => `https://briefs.brightwavesocial.studio/${slug}`;

const CREW = {
  u_soc_owner: { email: "owner@social.test", name: "Priya Anand", title: "Studio Lead", role: "admin" },
  u_soc_pm: { email: "pm@social.test", name: "Marcus Hale", title: "Producer", role: "pm" },
  u_soc_ed1: { email: "ed1@social.test", name: "Lena Fischer", title: "Editor", role: "contractor" },
  u_soc_ed2: { email: "ed2@social.test", name: "Diego Santos", title: "Editor", role: "contractor" },
  u_soc_ed3: { email: "ed3@social.test", name: "Yuki Tanaka", title: "Motion Designer", role: "contractor" },
  u_freelance_editor: { email: "editor@freelance.test", name: "Sage Okafor", title: "Editor", role: "contractor" },
  u_soc_client_lumen: { email: "lumen@social.test", name: "Harper Quinn", role: "client" },
  u_soc_client_verve: { email: "verve@social.test", name: "Tomas Reyes", role: "client" },
  u_soc_client_fern: { email: "fern@social.test", name: "Noor Haddad", role: "client" },
};

const EDITORS = ["u_soc_ed1", "u_soc_ed2", "u_soc_ed3", "u_freelance_editor"];

export default {
  build({ clock, locale }) {
    const es = locale === "es";
    const nameOf = (uid) => CREW[uid]?.name ?? "";
    const users = Object.entries(CREW).map(([uid, c]) => ({ uid, email: c.email, name: c.name }));

    const clients = [
      { id: "c_lumen", name: "Lumen Skincare", projectId: "p_lumen", clientUid: "u_soc_client_lumen" },
      { id: "c_verve", name: "Verve Energy", projectId: "p_verve", clientUid: "u_soc_client_verve" },
      { id: "c_fern", name: "Fernwood Outdoors", projectId: "p_fern", clientUid: "u_soc_client_fern" },
    ];

    const { subGroups, deliverables } = buildBatches(clients, es);

    const org = {
      id: "o_social",
      name: "Brightwave Social",
      ownerUid: "u_soc_owner",
      plan: "agency",
      _nameOf: nameOf,
      members: [
        m("u_soc_owner"),
        m("u_soc_pm"),
        m("u_soc_ed1"),
        m("u_soc_ed2"),
        m("u_soc_ed3"),
        m("u_freelance_editor"),
        m("u_soc_client_lumen", "c_lumen"),
        m("u_soc_client_verve", "c_verve"),
        m("u_soc_client_fern", "c_fern"),
      ],
      clients: clients.map((c) => ({
        id: c.id, name: c.name, meta: [
          { label: es ? "Industria" : "Industry", value: industryOf(c.id, es) },
          { label: es ? "Canales" : "Channels", value: "IG / TikTok / YT Shorts" },
        ],
      })),
      types: [
        { id: "dt_soc_reel", name: "Reel", weight: 2, order: 0 },
        { id: "dt_soc_short", name: "Short", weight: 2, order: 1 },
        { id: "dt_soc_static", name: "Static", weight: 1, order: 2 },
      ],
      projects: clients.map((c) => ({
        id: c.projectId, clientId: c.id, name: `${c.name} — Always-On Social`, defaultView: "deliverables",
        brief: { brandGuidelinesUrl: docUrl(`${c.id}/brand`), sopUrl: docUrl("sop/social-delivery"),
          links: ["Content calendar", "Caption bank"], fields: [{ label: "Cadence", value: "Monthly batch" }] },
      })),
      subGroups,
      deliverables,
      // A monthly retainer package per client; Lumen's is the headline.
      packages: [
        { id: "pkg_lumen_monthly", clientId: "c_lumen", projectId: "p_lumen", name: "Lumen — 20 Posts / Month",
          lines: [
            { typeId: "dt_soc_reel", quantity: 8, period: "month" },
            { typeId: "dt_soc_short", quantity: 8, period: "month" },
            { typeId: "dt_soc_static", quantity: 4, period: "month" },
          ], startsOn: clock.days(-20), active: true },
      ],
      tasks: [],
    };
    org.members.forEach((mem) => Object.assign(mem, crewFields(mem.uid)));

    return { primaryOrgId: "o_social", sharedEditorUid: "u_freelance_editor", users, orgs: [org] };
  },
};

// ── batch builder ─────────────────────────────────────────────────────────────
// Two monthly batches ("last month" delivered, "this month" in flight) per
// client, each a sub-group of ~ a dozen deliverables — ~40/month total across
// clients, in the Batch Create Wizard shape (one sub-group, round-robin
// assignees, staggered due dates).
function buildBatches(clients, es) {
  const subGroups = [];
  const deliverables = [];
  const TYPES = ["dt_soc_reel", "dt_soc_short", "dt_soc_static"];

  // Per-client monthly volumes chosen so the TOTAL "this month" ≈ 40.
  const volumes = { c_lumen: [14, 14], c_verve: [13, 13], c_fern: [13, 13] };
  const batchName = monthLabels(es);

  let sgOrder = 0;
  for (const c of clients) {
    const [lastN, thisN] = volumes[c.id];
    // Last month's batch — all delivered (quota usage + Ledger history).
    const lastSg = `sg_${c.id}_m1`;
    subGroups.push({ id: lastSg, projectId: c.projectId, name: batchName.last, order: sgOrder++ });
    for (let i = 0; i < lastN; i++) {
      const typeId = TYPES[i % TYPES.length];
      const id = `del_${c.id}_m1_${String(i + 1).padStart(2, "0")}`;
      deliverables.push(batchDel(id, c, lastSg, batchName.last, typeId, i, "delivered"));
    }
    // This month's batch — in flight across stages.
    const thisSg = `sg_${c.id}_m2`;
    subGroups.push({ id: thisSg, projectId: c.projectId, name: batchName.this, order: sgOrder++ });
    for (let i = 0; i < thisN; i++) {
      const typeId = TYPES[i % TYPES.length];
      const id = `del_${c.id}_m2_${String(i + 1).padStart(2, "0")}`;
      const d = batchDel(id, c, thisSg, batchName.this, typeId, i, "active");
      // One Lumen reel is the HERO: mid-review with the client's open comments.
      if (c.id === "c_lumen" && i === 0) {
        d.hero = true;
        d.priority = "high";
        d.clientVisible = true;
        d.versions = 2;
        d.stageStatuses = ["done", "done", "in_progress", "backlog"]; // skips discovery
        d.skipStageIds = ["s_discovery"];
        d.notes = [
          { authorUid: c.clientUid, body: "Can the product shot land a beat sooner?", inDays: -1, atHour: 2 },
          { authorUid: c.clientUid, body: "Caption color is hard to read on the light frames.", inDays: -1, atHour: 5 },
        ];
      }
      deliverables.push(d);
    }
  }
  return { subGroups, deliverables };
}

// Batch sub-group names. These are seeded DATA — document names a demo viewer
// reads on screen, not UI strings — so they follow --locale the way the client
// meta does. Both the sub-group doc and the deliverables' denormalized
// `subGroupName` take their value from here, so there is one spelling.
function monthLabels(es) {
  return es
    ? { last: "Mes pasado — Lote", this: "Este mes — Lote" }
    : { last: "Last month — Batch", this: "This month — Batch" };
}

function batchDel(id, client, subGroupId, subGroupName, typeId, i, status) {
  // Round-robin the batch across editors (what the wizard does), so workload
  // analytics differs per contractor.
  const assignee = EDITORS[(hashNum(id) + i) % EDITORS.length];
  const delivered = status === "delivered";
  return {
    id, clientId: client.id, projectId: client.projectId, subGroupId, subGroupName,
    typeId, name: `${client.name} — ${typeLabel(typeId)} ${String(i + 1).padStart(2, "0")}`,
    status, clientVisible: delivered || i < 3, order: i,
    versions: delivered ? 1 : i % 3 === 0 ? 1 : 0,
    dueInDays: delivered ? -(10 + (i % 10)) : 2 + (i % 12),
    defaultAssignee: assignee,
    skipStageIds: ["s_discovery"], // social work skips discovery
    stageStatuses: delivered ? undefined : batchStageStatuses(i),
    stageAssignees: undefined,
    priority: "normal",
    mediaUrl: (v) => cut(id, v),
    approvedBy: delivered ? client.clientUid : undefined,
    approvedVia: delivered ? "portal" : undefined,
    approvalNote: delivered ? "Approved." : undefined,
    deliveredInDays: delivered ? -(8 + (i % 8)) : undefined,
    approvedInDays: delivered ? -(8 + (i % 8)) : undefined,
  };
}

// With discovery skipped the active stages are capture/edit/review/approval.
function batchStageStatuses(i) {
  const phase = i % 4;
  if (phase === 0) return ["in_progress", "backlog", "backlog", "backlog"];
  if (phase === 1) return ["done", "in_progress", "backlog", "backlog"];
  if (phase === 2) return ["done", "done", "in_progress", "backlog"];
  return ["done", "backlog", "backlog", "backlog"];
}

function hashNum(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
function typeLabel(typeId) {
  return { dt_soc_reel: "Reel", dt_soc_short: "Short", dt_soc_static: "Static" }[typeId] ?? "Post";
}
function industryOf(id, es) {
  const map = {
    c_lumen: es ? "Belleza" : "Beauty",
    c_verve: es ? "Bebidas" : "Beverage",
    c_fern: es ? "Aire libre" : "Outdoor",
  };
  return map[id] ?? "";
}
function m(uid, clientId) {
  return { uid, role: CREW[uid].role, ...(clientId ? { clientId } : {}) };
}
function crewFields(uid) {
  const c = CREW[uid];
  return { displayName: c.name, email: c.email, ...(c.title ? { title: c.title } : {}) };
}
