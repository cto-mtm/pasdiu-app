// wedding-films — a two-person wedding & event videography studio. Clients are
// couples (fictional). Each wedding produces a teaser, a highlight film, the
// full ceremony, and social cut-downs; shoot days are Recording Sessions;
// packages are what the couple booked; one highlight cut sits mid-review with
// the couple's timestamped comments.
import { makeRng } from "../lib.mjs";

const cut = (id, v) => `https://viewing.evergreenweddingfilms.studio/${id}/v${v}`;
const gallery = (slug) => `https://gallery.evergreenweddingfilms.studio/${slug}`;

const CREW = {
  u_wed_owner: { email: "owner@weddingfilms.test", name: "Mara Ellison", title: "Studio Lead", role: "admin" },
  u_wed_shooter: { email: "shooter@weddingfilms.test", name: "Theo Park", title: "Lead Filmmaker", role: "contractor" },
  // The shared freelance editor — holds a seat in several profiles' orgs,
  // which is what drives the org switcher. One account, many workspaces.
  u_freelance_editor: { email: "editor@freelance.test", name: "Sage Okafor", title: "Editor", role: "contractor" },
  u_wed_bly: { email: "bly@weddingfilms.test", name: "Jordan Bly", role: "client" },
  u_wed_renteria: { email: "renteria@weddingfilms.test", name: "Alex Rentería", role: "client" },
};

export default {
  build({ clock, locale }) {
    const es = locale === "es";
    const rng = makeRng(20260815);
    const nameOf = (uid) => CREW[uid]?.name ?? "";

    const users = Object.entries(CREW).map(([uid, c]) => ({ uid, email: c.email, name: c.name }));

    const org = {
      id: "o_wedding",
      name: "Evergreen Wedding Films",
      ownerUid: "u_wed_owner",
      plan: "studio",
      _nameOf: nameOf,
      members: [
        m("u_wed_owner"),
        m("u_wed_shooter"),
        m("u_freelance_editor"),
        m("u_wed_bly", "c_bly"),
        m("u_wed_renteria", "c_renteria"),
      ],
      // Clients are couples.
      clients: [
        { id: "c_bly", name: "Jordan & Sam Bly", meta: [
          { label: es ? "Evento" : "Event", value: es ? "Boda" : "Wedding" },
          { label: es ? "Fecha" : "Date", value: "Jun 21" },
          { label: es ? "Sede" : "Venue", value: "Larkspur Barn" },
        ] },
        { id: "c_renteria", name: "Alex & Priya Rentería", meta: [
          { label: es ? "Evento" : "Event", value: es ? "Boda" : "Wedding" },
          { label: es ? "Fecha" : "Date", value: "Aug 9" },
          { label: es ? "Sede" : "Venue", value: "Harbor Point" },
        ] },
      ],
      types: [
        { id: "dt_wed_teaser", name: "Teaser", weight: 2, order: 0 },
        { id: "dt_wed_highlight", name: "Highlight Film", weight: 10, order: 1 },
        { id: "dt_wed_ceremony", name: "Full Ceremony", weight: 8, order: 2 },
        { id: "dt_wed_social", name: "Social Cut-down", weight: 1, order: 3 },
      ],
      projects: [
        { id: "p_bly", clientId: "c_bly", name: "Bly Wedding — June", defaultView: "deliverables",
          brief: { brandGuidelinesUrl: gallery("bly/moodboard"), sopUrl: gallery("sop/wedding-delivery"),
            links: ["Shot list", "Song choices"], fields: [{ label: "Runtime", value: "4–6 min" }, { label: "Aspect", value: "16:9" }] } },
        { id: "p_renteria", clientId: "c_renteria", name: "Rentería Wedding — August", defaultView: "deliverables",
          brief: { brandGuidelinesUrl: gallery("renteria/moodboard"), sopUrl: gallery("sop/wedding-delivery"),
            links: ["Shot list"], fields: [{ label: "Runtime", value: "5–7 min" }] } },
      ],
      subGroups: [
        { id: "sg_bly_films", projectId: "p_bly", name: "Wedding Films", order: 0 },
        { id: "sg_renteria_films", projectId: "p_renteria", name: "Wedding Films", order: 0 },
      ],
      deliverables: [
        // Bly wedding (shot in June, now in post): teaser delivered, highlight
        // mid-review (the hero), ceremony in edit, socials queued.
        del("del_bly_teaser", "c_bly", "p_bly", "sg_bly_films", "Wedding Films", "dt_wed_teaser", "Bly — Teaser (60s)", "delivered", true, 0, 2, -20, "u_freelance_editor", {
          mediaUrl: (v) => cut("del_bly_teaser", v),
          // Proxy approval: the couple approved verbally at an in-studio
          // viewing, so the owner recorded it on their behalf (approvedVia
          // 'in_person', manager uid as approver — the one proxy approval).
          approvedBy: "u_wed_owner", approvedVia: "in_person", approvalNote: "Couple approved at the in-studio viewing — cleared to deliver.", deliveredInDays: -18, approvedInDays: -18,
        }),
        del("del_bly_highlight", "c_bly", "p_bly", "sg_bly_films", "Wedding Films", "dt_wed_highlight", "Bly — Highlight Film", "active", true, 1, 3, 4, "u_freelance_editor", {
          priority: "high", hero: true, mediaUrl: (v) => cut("del_bly_highlight", v),
          // Stages: discovery done, capture done, edit done, review in progress.
          stageStatuses: ["done", "done", "done", "in_progress", "backlog"],
          stageAssignees: ["u_wed_owner", "u_wed_shooter", "u_freelance_editor", "u_freelance_editor", "u_freelance_editor"],
          notes: [
            { authorUid: "u_wed_bly", body: "Can we use the first-look take at 0:48 instead?", inDays: -2, atHour: 2 },
            { authorUid: "u_wed_bly", body: "The vows audio dips a little around 2:30.", inDays: -1, atHour: 5 },
            { authorUid: "u_wed_bly", body: "Could the sparkler exit be a touch longer at the end?", inDays: -1, atHour: 6 },
          ],
        }),
        del("del_bly_ceremony", "c_bly", "p_bly", "sg_bly_films", "Wedding Films", "dt_wed_ceremony", "Bly — Full Ceremony", "active", false, 2, 1, 10, "u_freelance_editor", {
          mediaUrl: (v) => cut("del_bly_ceremony", v), stageStatuses: ["done", "done", "in_progress", "backlog", "backlog"],
          stageAssignees: ["u_wed_owner", "u_wed_shooter", "u_freelance_editor", "u_freelance_editor", "u_freelance_editor"],
        }),
        del("del_bly_social", "c_bly", "p_bly", "sg_bly_films", "Wedding Films", "dt_wed_social", "Bly — Social Cut-downs ×3", "active", false, 3, 0, 14, "u_freelance_editor", {
          skipStageIds: ["s_discovery"], stageStatuses: ["done", "backlog", "backlog", "backlog"],
          stageAssignees: ["u_wed_shooter", "u_freelance_editor", "u_freelance_editor", "u_freelance_editor"],
        }),
        // Rentería wedding (shot in August, early post).
        del("del_ren_teaser", "c_renteria", "p_renteria", "sg_renteria_films", "Wedding Films", "dt_wed_teaser", "Rentería — Teaser (60s)", "active", true, 0, 1, 6, "u_freelance_editor", {
          mediaUrl: (v) => cut("del_ren_teaser", v), stageStatuses: ["done", "done", "in_progress", "backlog", "backlog"],
          stageAssignees: ["u_wed_owner", "u_wed_shooter", "u_freelance_editor", "u_freelance_editor", "u_freelance_editor"],
        }),
        del("del_ren_highlight", "c_renteria", "p_renteria", "sg_renteria_films", "Wedding Films", "dt_wed_highlight", "Rentería — Highlight Film", "active", false, 1, 0, 20, "u_freelance_editor", {
          stageStatuses: ["done", "done", "backlog", "backlog", "backlog"],
          stageAssignees: ["u_wed_owner", "u_wed_shooter", "u_freelance_editor", "u_freelance_editor", "u_freelance_editor"],
        }),
      ],
      // Packages = what each couple booked.
      packages: [
        { id: "pkg_bly", clientId: "c_bly", projectId: "p_bly", name: "Bly — Signature Collection",
          lines: [
            { typeId: "dt_wed_teaser", quantity: 1, period: "once" },
            { typeId: "dt_wed_highlight", quantity: 1, period: "once" },
            { typeId: "dt_wed_ceremony", quantity: 1, period: "once" },
            { typeId: "dt_wed_social", quantity: 3, period: "once" },
          ], startsOn: clock.days(-30), active: true },
        { id: "pkg_renteria", clientId: "c_renteria", projectId: "p_renteria", name: "Rentería — Signature Collection",
          lines: [
            { typeId: "dt_wed_teaser", quantity: 1, period: "once" },
            { typeId: "dt_wed_highlight", quantity: 1, period: "once" },
          ], startsOn: clock.days(-10), active: true },
      ],
      // Shoot days as Recording Sessions. The Bly shoots are in the past
      // (capture done), the Rentería day is upcoming.
      sessions: [
        { id: "ses_bly_ceremony", clientId: "c_bly", projectId: "p_bly", name: "Bly — Ceremony & Reception", location: "Larkspur Barn",
          date: clock.days(-30), startsAt: clock.at(-30, 14), endsAt: clock.at(-30, 23), taskIds: ["del_bly_highlight_s_capture", "del_bly_ceremony_s_capture"], notes: "Two cameras + gimbal. Golden hour at 7pm." },
        { id: "ses_ren_prep", clientId: "c_renteria", projectId: "p_renteria", name: "Rentería — Getting Ready", location: "Harbor Point Suites",
          date: clock.days(2), startsAt: clock.at(2, 10), endsAt: clock.at(2, 13), taskIds: ["del_ren_teaser_s_capture"], notes: "Detail shots of rings and dress first." },
      ],
      tasks: [
        // A small amount of completed, standalone post-production work for the
        // Ledger/Analytics history (the Bly wedding wrapped weeks ago).
        ...history(rng),
      ],
    };
    org.members.forEach((mem) => Object.assign(mem, crewFields(mem.uid)));

    return { primaryOrgId: "o_wedding", sharedEditorUid: "u_freelance_editor", users, orgs: [org] };
  },
};

// ── builders ──────────────────────────────────────────────────────────────────
function m(uid, clientId) {
  return { uid, role: CREW[uid].role, ...(clientId ? { clientId } : {}) };
}
function crewFields(uid) {
  const c = CREW[uid];
  return { displayName: c.name, email: c.email, ...(c.title ? { title: c.title } : {}) };
}
function del(id, clientId, projectId, subGroupId, subGroupName, typeId, name, status, clientVisible, order, versions, dueInDays, defaultAssignee, extra = {}) {
  return {
    id, clientId, projectId, subGroupId, subGroupName, typeId, name, status, clientVisible, order, versions, dueInDays, defaultAssignee,
    priority: extra.priority ?? "normal", skipStageIds: extra.skipStageIds, hero: extra.hero,
    stageStatuses: extra.stageStatuses, stageAssignees: extra.stageAssignees,
    mediaUrl: extra.mediaUrl, notes: extra.notes,
    approvedBy: extra.approvedBy, approvedVia: extra.approvedVia, approvalNote: extra.approvalNote,
    deliveredInDays: extra.deliveredInDays, approvedInDays: extra.approvedInDays,
  };
}
function history(rng) {
  const WORK = ["Bly — color grade pass", "Bly — audio sweetening", "Bly — teaser v1 export", "Bly — social teaser (vertical)", "Bly — venue B-roll select", "Bly — ring detail insert"];
  const crew = ["u_freelance_editor", "u_wed_shooter"];
  return WORK.map((title, i) => {
    const daysAgo = -(5 + Math.floor(rng() * 35));
    return {
      id: `hist_wed_${String(i + 1).padStart(2, "0")}`,
      subGroupId: "sg_bly_films", projectId: "p_bly", clientId: "c_bly", title,
      status: "done", assigneeUid: crew[i % crew.length],
      dueInDays: daysAgo + 1, completedInDays: daysAgo, createdInDays: daysAgo - 4,
      order: 100 + i, versions: 0, clientVisible: true,
    };
  });
}
