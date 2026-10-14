// podcast-network — audio production. Each SHOW is a client + project; each
// EPISODE is a deliverable moving through a custom pipeline
// record → edit → mix → review → publish; audio cuts are versions. A
// "30 episodes / month" package has real quota usage this period.

const cut = (id, v) => `https://listen.waveformnetwork.studio/${id}/v${v}`;
const docUrl = (slug) => `https://notes.waveformnetwork.studio/${slug}`;

// A show-production pipeline. Same WorkflowStage shape as DEFAULT_PIPELINE_STAGES;
// Review and Publish are the client-facing stages (approve + release).
const PIPELINE = [
  { id: "s_record", name: "Record", optional: false, clientFacing: false, durationHours: 24 },
  { id: "s_edit", name: "Edit", optional: false, clientFacing: false, durationHours: 48 },
  { id: "s_mix", name: "Mix", optional: false, clientFacing: false, durationHours: 24 },
  { id: "s_review", name: "Review", optional: false, clientFacing: true, durationHours: 24 },
  { id: "s_publish", name: "Publish", optional: false, clientFacing: true, durationHours: 12 },
];

const CREW = {
  u_pod_owner: { email: "owner@podcast.test", name: "Imani Blake", title: "Studio Lead", role: "admin" },
  u_pod_producer: { email: "producer@podcast.test", name: "Dov Katz", title: "Producer", role: "pm" },
  u_pod_engineer: { email: "engineer@podcast.test", name: "Rin Takahashi", title: "Audio Engineer", role: "contractor" },
  u_freelance_editor: { email: "editor@freelance.test", name: "Sage Okafor", title: "Editor", role: "contractor" },
  u_pod_host_tf: { email: "truefrontier@podcast.test", name: "Casey Lindel", role: "client" },
  u_pod_host_kt: { email: "kitchentable@podcast.test", name: "Marisol Vega", role: "client" },
};

export default {
  build({ clock, locale }) {
    const es = locale === "es";
    const nameOf = (uid) => CREW[uid]?.name ?? "";
    const users = Object.entries(CREW).map(([uid, c]) => ({ uid, email: c.email, name: c.name }));

    // Episode dates are whole-day offsets, so this needs no clock and no PRNG:
    // the episode number IS the schedule.
    const episodes = buildEpisodes();

    const org = {
      id: "o_podcast",
      name: "Waveform Podcast Network",
      ownerUid: "u_pod_owner",
      plan: "studio",
      pipeline: PIPELINE,
      _nameOf: nameOf,
      members: [
        m("u_pod_owner"),
        m("u_pod_producer"),
        m("u_pod_engineer"),
        m("u_freelance_editor"),
        m("u_pod_host_tf", "c_truefrontier"),
        m("u_pod_host_kt", "c_kitchentable"),
      ],
      clients: [
        { id: "c_truefrontier", name: "True Frontier (show)", meta: [
          { label: es ? "Formato" : "Format", value: es ? "Entrevista" : "Interview" },
          { label: es ? "Presentador" : "Host", value: "Casey Lindel" },
          { label: es ? "Cadencia" : "Cadence", value: es ? "Semanal" : "Weekly" },
        ] },
        { id: "c_kitchentable", name: "Kitchen Table (show)", meta: [
          { label: es ? "Formato" : "Format", value: es ? "Co-presentado" : "Co-hosted" },
          { label: es ? "Presentadora" : "Host", value: "Marisol Vega" },
        ] },
      ],
      types: [
        { id: "dt_pod_episode", name: "Episode", weight: 5, order: 0 },
        { id: "dt_pod_bonus", name: "Bonus / Clip", weight: 1, order: 1 },
      ],
      projects: [
        { id: "p_truefrontier", clientId: "c_truefrontier", name: "True Frontier — Season 3", defaultView: "deliverables",
          brief: { brandGuidelinesUrl: docUrl("truefrontier/style"), sopUrl: docUrl("sop/episode-pipeline"),
            links: ["Loudness spec (-16 LUFS)", "Intro/outro beds"], fields: [{ label: "Target length", value: "35–45 min" }] } },
        { id: "p_kitchentable", clientId: "c_kitchentable", name: "Kitchen Table — Season 1", defaultView: "deliverables",
          brief: { brandGuidelinesUrl: docUrl("kitchentable/style"), sopUrl: docUrl("sop/episode-pipeline"),
            links: ["Loudness spec (-16 LUFS)"], fields: [{ label: "Target length", value: "25–30 min" }] } },
      ],
      subGroups: [
        { id: "sg_tf_eps", projectId: "p_truefrontier", name: "Episodes", order: 0 },
        { id: "sg_kt_eps", projectId: "p_kitchentable", name: "Episodes", order: 0 },
      ],
      deliverables: episodes,
      // The "30 episodes / month" package the network sold True Frontier.
      packages: [
        { id: "pkg_tf_monthly", clientId: "c_truefrontier", projectId: "p_truefrontier", name: "True Frontier — 30 Episodes / Month",
          lines: [{ typeId: "dt_pod_episode", quantity: 30, period: "month" }], startsOn: clock.days(-15), active: true },
      ],
      sessions: [
        { id: "ses_tf_record", clientId: "c_truefrontier", projectId: "p_truefrontier", name: "True Frontier — Studio record block", location: "Booth A",
          date: clock.days(1), startsAt: clock.at(1, 10), endsAt: clock.at(1, 16), taskIds: episodes.filter((d) => d.status === "active").slice(0, 2).map((d) => `${d.id}_s_record`), notes: "Back-to-back guest sessions. Reset mics between." },
      ],
    };
    org.members.forEach((mem) => Object.assign(mem, crewFields(mem.uid)));

    return { primaryOrgId: "o_podcast", sharedEditorUid: "u_freelance_editor", users, orgs: [org] };
  },
};

// ── episode builder ─────────────────────────────────────────────────────────
// True Frontier: enough DELIVERED episodes this period to show real quota
// usage against the 30/month line, plus a handful in-flight across stages, and
// one mid-review HERO episode with the host's timestamped comments. Kitchen
// Table adds a second show so the org switcher / per-client analytics have
// more than one client.
function buildEpisodes() {
  const out = [];
  const engineerOrEditor = ["u_pod_engineer", "u_freelance_editor"];

  // 24 delivered True Frontier episodes WITHIN the current monthly window
  // (startsOn is 15 days ago → window is [-15d, +15d]), so the "30 / month"
  // quota shows a meaningful 24 + in-flight usage, matching the widget.
  for (let i = 1; i <= 24; i++) {
    const n = String(i).padStart(2, "0");
    // Spread deliveries across the last ~14 days (all inside the window).
    const deliveredDay = -(14 - Math.floor((i - 1) / 2));
    out.push(episode(`del_tf_ep${n}`, "c_truefrontier", "p_truefrontier", "sg_tf_eps", `True Frontier — Ep ${i}`, "delivered", 1, {
      order: i, dueInDays: deliveredDay - 2, versions: 2, defaultAssignee: engineerOrEditor[i % 2],
      deliveredInDays: deliveredDay, approvedBy: "u_pod_host_tf", approvedVia: "portal", approvalNote: "Approved for release.",
      mediaUrl: (v) => cut(`del_tf_ep${n}`, v),
    }));
  }

  // In-flight True Frontier episodes across the pipeline.
  out.push(episode("del_tf_ep25", "c_truefrontier", "p_truefrontier", "sg_tf_eps", "True Frontier — Ep 25", "active", 1, {
    order: 25, dueInDays: 2, versions: 1, defaultAssignee: "u_pod_engineer",
    stageStatuses: ["done", "done", "in_progress", "backlog", "backlog"],
    stageAssignees: ["u_pod_engineer", "u_freelance_editor", "u_pod_engineer", "u_freelance_editor", "u_pod_producer"],
    mediaUrl: (v) => cut("del_tf_ep25", v),
  }));
  // HERO: Ep 26 is mixed and sitting in Review with the host's open comments.
  out.push(episode("del_tf_ep26", "c_truefrontier", "p_truefrontier", "sg_tf_eps", "True Frontier — Ep 26", "active", 1, {
    order: 26, dueInDays: 1, versions: 3, defaultAssignee: "u_freelance_editor", hero: true, priority: "high",
    stageStatuses: ["done", "done", "done", "in_progress", "backlog"],
    stageAssignees: ["u_pod_engineer", "u_freelance_editor", "u_pod_engineer", "u_freelance_editor", "u_pod_producer"],
    mediaUrl: (v) => cut("del_tf_ep26", v),
    notes: [
      { authorUid: "u_pod_host_tf", body: "Trim the dead air at 03:12 before the second question.", inDays: -1, atHour: 2 },
      { authorUid: "u_pod_host_tf", body: "Guest's audio is hot around 18:40 — can we ride it down?", inDays: -1, atHour: 4 },
    ],
  }));
  out.push(episode("del_tf_ep27", "c_truefrontier", "p_truefrontier", "sg_tf_eps", "True Frontier — Ep 27", "active", 0, {
    order: 27, dueInDays: 4, versions: 1, defaultAssignee: "u_pod_engineer",
    stageStatuses: ["done", "in_progress", "backlog", "backlog", "backlog"],
    stageAssignees: ["u_pod_engineer", "u_freelance_editor", "u_pod_engineer", "u_freelance_editor", "u_pod_producer"],
    mediaUrl: (v) => cut("del_tf_ep27", v),
  }));

  // Kitchen Table — a lighter second show.
  out.push(episode("del_kt_ep01", "c_kitchentable", "p_kitchentable", "sg_kt_eps", "Kitchen Table — Ep 1", "delivered", 1, {
    order: 0, dueInDays: -12, versions: 2, defaultAssignee: "u_freelance_editor",
    deliveredInDays: -10, approvedBy: "u_pod_host_kt", approvedVia: "portal", approvalNote: "Love it!",
    mediaUrl: (v) => cut("del_kt_ep01", v),
  }));
  out.push(episode("del_kt_ep02", "c_kitchentable", "p_kitchentable", "sg_kt_eps", "Kitchen Table — Ep 2", "active", 1, {
    order: 1, dueInDays: 5, versions: 1, defaultAssignee: "u_freelance_editor",
    stageStatuses: ["done", "done", "backlog", "backlog", "backlog"],
    stageAssignees: ["u_pod_engineer", "u_freelance_editor", "u_pod_engineer", "u_freelance_editor", "u_pod_producer"],
    mediaUrl: (v) => cut("del_kt_ep02", v),
  }));
  return out;
}

function episode(id, clientId, projectId, subGroupId, name, status, clientVisible, extra) {
  return {
    id, clientId, projectId, subGroupId, subGroupName: "Episodes", typeId: "dt_pod_episode", name, status,
    clientVisible: !!clientVisible, order: extra.order, versions: extra.versions, dueInDays: extra.dueInDays,
    defaultAssignee: extra.defaultAssignee, priority: extra.priority ?? "normal", hero: extra.hero,
    stageStatuses: extra.stageStatuses, stageAssignees: extra.stageAssignees,
    mediaUrl: extra.mediaUrl, notes: extra.notes,
    approvedBy: extra.approvedBy, approvedVia: extra.approvedVia, approvalNote: extra.approvalNote,
    // An episode is approved for release on the day it ships unless the caller
    // says otherwise.
    deliveredInDays: extra.deliveredInDays, approvedInDays: extra.approvedInDays ?? extra.deliveredInDays,
  };
}
function m(uid, clientId) {
  return { uid, role: CREW[uid].role, ...(clientId ? { clientId } : {}) };
}
function crewFields(uid) {
  const c = CREW[uid];
  return { displayName: c.name, email: c.email, ...(c.title ? { title: c.title } : {}) };
}
