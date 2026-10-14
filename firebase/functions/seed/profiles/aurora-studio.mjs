// aurora-studio — the DEFAULT profile. It is the app's original dev dataset
// (o_pasdiu "Pasdiu Studio" + o_northlight "Northlight Post", with u_editor a
// contractor in BOTH), with the marketing touch-up folded in and OWNED here:
//  - realistic people names instead of role names, plus crew titles;
//  - review/brief links on clearly fictional hosts;
//  - 6–8 weeks of completed work so Analytics and the Ledger have history.
//
// Ids, org ids, roles and the shared-editor membership are IDENTICAL to the
// pre-refactor seed on purpose — the multi-tenant scenario and the e2e tests
// depend on o_pasdiu / o_northlight / u_editor-in-both staying exactly so.
import { makeRng } from "../lib.mjs";

// Fictional review/brief hosts (never a real Drive/Dropbox/Frame.io URL).
const cut = (id, v) => `https://review.aurorafilms.studio/cuts/${id}-v${v}`;
const brandUrl = (slug) => `https://brand.studioshare.co/${slug}`;

// Crew: realistic names + crew titles (titles stay in English per the rules).
const CREW = {
  u_admin: { email: "admin@pasdiu.test", name: "Ava Moreno", title: "Studio Lead" },
  u_pm: { email: "pm@pasdiu.test", name: "Paula Ramos", title: "Producer" },
  u_editor: { email: "editor@pasdiu.test", name: "Eddie Cross", title: "Editor" },
  u_editor2: { email: "editor2@pasdiu.test", name: "Nora Vela", title: "Colorist" },
  u_client: { email: "client@pasdiu.test", name: "Cleo Marsh" },
  u_north: { email: "north@pasdiu.test", name: "Nils Lindqvist", title: "Studio Lead" },
};

export default {
  build({ clock, locale }) {
    const es = locale === "es";
    const rng = makeRng(20260714);
    const nameOf = (uid) => CREW[uid]?.name ?? "";

    const users = Object.entries(CREW).map(([uid, c]) => ({ uid, email: c.email, name: c.name }));

    // ── o_pasdiu (Studio plan) ──────────────────────────────────────────────
    const pasdiu = {
      id: "o_pasdiu",
      name: "Pasdiu Studio",
      ownerUid: "u_admin",
      plan: "studio",
      _nameOf: nameOf,
      members: [
        member("u_admin", "admin"),
        member("u_pm", "pm"),
        member("u_editor", "contractor"),
        member("u_editor2", "contractor"),
        member("u_client", "client", "c_aurora"),
      ],
      clients: [
        { id: "c_aurora", name: "Aurora Films", meta: [
          { label: es ? "Industria" : "Industry", value: es ? "Cine y TV" : "Film & TV" },
          { label: es ? "Contacto" : "Main contact", value: "Dana Wells" },
          { label: es ? "Zona horaria" : "Timezone", value: "PT" },
        ] },
        { id: "c_northwind", name: "Northwind Media", meta: [
          { label: es ? "Industria" : "Industry", value: es ? "Publicidad" : "Advertising" },
          { label: es ? "Contacto" : "Main contact", value: "Ravi Okonkwo" },
        ] },
      ],
      types: [
        { id: "dt_longform_pasdiu", name: "Long-form", weight: 15, order: 0 },
        { id: "dt_short_pasdiu", name: "Short", weight: 3, order: 1 },
        { id: "dt_clip_pasdiu", name: "Clip", weight: 1, order: 2 },
      ],
      projects: [
        { id: "p_summer", clientId: "c_aurora", name: "Summer Launch", defaultView: "kanban",
          brief: { brandGuidelinesUrl: brandUrl("aurora/brand.pdf"), sopUrl: brandUrl("aurora/sop"),
            links: ["Master folder", "Music license sheet"],
            fields: [{ label: "Aspect ratio", value: "9:16" }, { label: "Max runtime", value: "30s" }, { label: "Delivery", value: "H.264 / MP4" }] } },
        { id: "p_sizzle", clientId: "c_aurora", name: "Brand Sizzle", defaultView: "list",
          brief: { brandGuidelinesUrl: brandUrl("aurora/brand.pdf"), sopUrl: "", links: ["Storyboard v2"], fields: [{ label: "Aspect ratio", value: "16:9" }] } },
        { id: "p_q3", clientId: "c_northwind", name: "Q3 Campaign", defaultView: "kanban",
          brief: { brandGuidelinesUrl: brandUrl("northwind/brand.pdf"), sopUrl: brandUrl("northwind/sop"), links: ["Brand kit", "Voiceover script"], fields: [] } },
      ],
      subGroups: [
        { id: "sg_may", projectId: "p_summer", name: "May archive", order: 0 },
        { id: "sg_june", projectId: "p_summer", name: "June archive", order: 1 },
        { id: "sg_reels", projectId: "p_summer", name: "Instagram Reels", order: 2 },
        { id: "sg_yt", projectId: "p_summer", name: "YouTube Cutdowns", order: 3 },
        { id: "sg_hero", projectId: "p_sizzle", name: "Hero Film", order: 0 },
        { id: "sg_tiktok", projectId: "p_q3", name: "TikToks", order: 0 },
        { id: "sg_gifs", projectId: "p_q3", name: "Newsletter GIFs", order: 1 },
      ],
      tasks: [
        task("t14", "sg_may", "p_summer", "c_aurora", "May recap reel", "done", "u_editor", -60, 0, 1, true),
        task("t15", "sg_june", "p_summer", "c_aurora", "June recap reel", "done", "u_editor2", -30, 0, 1, true),
        task("t1", "sg_reels", "p_summer", "c_aurora", "Reels cover thumbnails", "in_progress", "u_editor", 2, 0, 2, true),
        task("t2", "sg_reels", "p_summer", "c_aurora", "Caption + hashtag pack", "revisions", "u_editor2", 1, 1, 3, true,
          { notes: [
            { authorUid: "u_pm", body: "Tighten the first 2 seconds.", inDays: -1 },
            { authorUid: "u_client", body: "Logo should hold a beat longer.", inDays: -1 },
          ], mediaUrl: cut("t2", 3) }),
        task("t3", "sg_reels", "p_summer", "c_aurora", "Music licensing check", "backlog", "u_editor", 5, 2, 0, false),
        task("t4", "sg_yt", "p_summer", "c_aurora", "Cutdown captions (EN/ES)", "approved", "u_editor2", -1, 0, 2, true, { mediaUrl: cut("t4", 2) }),
        task("t5", "sg_yt", "p_summer", "c_aurora", "30s Cutdown", "done", "u_editor", -3, 1, 1, true, { mediaUrl: cut("t5", 1) }),
        task("t6", "sg_hero", "p_sizzle", "c_aurora", "Hero Film — Grade", "in_progress", "u_editor2", 4, 0, 1, false, { mediaUrl: cut("t6", 1) }),
        task("t7", "sg_hero", "p_sizzle", "c_aurora", "Hero Film — Sound mix", "blocked", "u_editor", 7, 1, 0, false,
          { blockedReason: "Waiting on VO stems from the client's audio vendor." }),
        task("t8", "sg_tiktok", "p_q3", "c_northwind", "TikTok 01 — Hook edit", "revisions", "u_editor", 1, 0, 2, true, { mediaUrl: cut("t8", 2) }),
        task("t9", "sg_tiktok", "p_q3", "c_northwind", "TikTok 02 — Trend cut", "in_progress", "u_editor2", 3, 1, 1, true, { mediaUrl: cut("t9", 1) }),
        task("t10", "sg_gifs", "p_q3", "c_northwind", "Newsletter GIF pack", "delivered", "u_editor2", -2, 0, 1, false,
          { deliveryNote: "Final pack delivered via shared folder → Marketing/GIFs, handed to Sam.", mediaUrl: cut("t10", 1) }),
        // History: 6–8 weeks of completed work for Analytics + the Ledger.
        ...history(rng, cut),
      ],
      deliverables: [
        del("del_1", "c_aurora", "p_summer", "sg_reels", "Instagram Reels", "dt_short_pasdiu", "Reel 01 — Teaser", "active", true, 0, 2, 6, "u_editor"),
        del("del_2", "c_aurora", "p_summer", "sg_reels", "Instagram Reels", "dt_short_pasdiu", "Reel 02 — Product hero", "active", true, 1, 3, 9, "u_editor", {
          priority: "high",
          hero: true,
          mediaUrl: (v) => cut("del_2", v),
          notes: [
            { authorUid: "u_client", body: "Love the hero shot — can we hold on the logo at 0:12?", inDays: -2, atHour: 3 },
            { authorUid: "u_client", body: "The CTA text comes in a touch fast at the end.", inDays: -1, atHour: 7 },
          ],
        }),
        del("del_3", "c_aurora", "p_summer", "sg_reels", "Instagram Reels", "dt_short_pasdiu", "Reel 03 — Testimonial", "active", false, 2, 0, 12, "u_editor2", { priority: "low", skipStageIds: ["s_discovery"] }),
        del("del_4", "c_aurora", "p_summer", "sg_yt", "YouTube Cutdowns", "dt_longform_pasdiu", "60s Cutdown", "delivered", true, 0, 2, -4, "u_editor", {
          mediaUrl: (v) => cut("del_4", v),
          approvedBy: "u_client", approvedVia: "portal", approvalNote: "Looks great — approved!",
        }),
      ],
      packages: [
        { id: "pkg_summer", clientId: "c_aurora", projectId: "p_summer", name: "Summer Launch — Monthly",
          lines: [{ typeId: "dt_short_pasdiu", quantity: 8, period: "month" }, { typeId: "dt_longform_pasdiu", quantity: 2, period: "month" }],
          startsOn: clock.days(-30), active: true },
        { id: "pkg_q3", clientId: "c_northwind", projectId: "p_q3", name: "Q3 Campaign — Quarterly",
          lines: [{ typeId: "dt_short_pasdiu", quantity: 12, period: "quarter" }, { typeId: "dt_clip_pasdiu", quantity: 20, period: "quarter" }],
          startsOn: clock.days(-15), active: true },
      ],
      sessions: [
        { id: "ses_1", clientId: "c_aurora", projectId: "p_summer", name: "Summer Reels — Studio A", location: "Studio A, Downtown",
          date: clock.days(3), startsAt: clock.days(3), endsAt: clock.days(3), taskIds: ["del_1_s_capture", "del_2_s_capture"],
          notes: "Bring extra lighting kits. Talent arrives at 9 AM." },
        { id: "ses_2", clientId: "c_northwind", projectId: "p_q3", name: "TikTok batch shoot", location: "Northwind HQ rooftop",
          date: clock.days(5), startsAt: clock.days(5), endsAt: clock.days(5), taskIds: ["t8", "t9"], notes: "Confirm props delivery the day before." },
      ],
    };

    // Capture member display names/titles.
    pasdiu.members.forEach((m) => Object.assign(m, crewFields(m.uid)));

    // ── o_northlight (Free plan, at seat limit on purpose) ───────────────────
    const northlight = {
      id: "o_northlight",
      name: "Northlight Post",
      ownerUid: "u_north",
      plan: "free",
      _nameOf: nameOf,
      members: [
        member("u_north", "admin"),
        member("u_editor", "contractor"), // shared contractor — second workspace
        member("u_editor2", "contractor"), // fills the 3rd free seat
      ],
      clients: [
        { id: "c_beacon", name: "Beacon Coffee", meta: [
          { label: es ? "Industria" : "Industry", value: es ? "Alimentos y bebidas" : "Food & Beverage" },
          { label: es ? "Contacto" : "Main contact", value: "June Park" },
        ] },
      ],
      types: [
        { id: "dt_longform_north", name: "Long-form", weight: 15, order: 0 },
        { id: "dt_short_north", name: "Short", weight: 3, order: 1 },
        { id: "dt_clip_north", name: "Clip", weight: 1, order: 2 },
      ],
      projects: [
        { id: "p_roast", clientId: "c_beacon", name: "Roast Reveal", defaultView: "kanban",
          brief: { brandGuidelinesUrl: brandUrl("beacon/brand.pdf"), sopUrl: "", links: ["Shot list"], fields: [{ label: "Aspect ratio", value: "1:1" }] } },
      ],
      subGroups: [
        { id: "sg_spots", projectId: "p_roast", name: "Launch Spots", order: 0 },
      ],
      tasks: [
        task("t11", "sg_spots", "p_roast", "c_beacon", "Roast reveal mood board", "in_progress", "u_editor", 3, 0, 1, true, { mediaUrl: cut("t11", 1), noteAuthor: "u_north" }),
        task("t12", "sg_spots", "p_roast", "c_beacon", "Spot 02 — Barista story", "backlog", "u_editor", 6, 1, 0, false),
        task("t13", "sg_spots", "p_roast", "c_beacon", "Spot 03 — Grand opening", "revisions", "u_north", 1, 2, 2, true, { mediaUrl: cut("t13", 2), noteAuthor: "u_north" }),
      ],
      deliverables: [
        del("del_5", "c_beacon", "p_roast", "sg_spots", "Launch Spots", "dt_short_north", "Spot 01 — Roast reveal", "active", true, 0, 1, 8, "u_editor", { mediaUrl: (v) => cut("del_5", v), noteAuthor: "u_north" }),
      ],
      sessions: [
        { id: "ses_3", clientId: "c_beacon", projectId: "p_roast", name: "Roast reveal on-location", location: "Beacon Coffee flagship, 4th St.",
          date: clock.days(7), startsAt: clock.days(7), endsAt: clock.days(7), taskIds: ["del_5_s_capture"], notes: "Barista consent forms needed." },
      ],
    };
    northlight.members.forEach((m) => Object.assign(m, crewFields(m.uid)));

    return {
      primaryOrgId: "o_pasdiu",
      sharedEditorUid: "u_editor",
      users,
      orgs: [pasdiu, northlight],
    };
  },
};

// ── builders ──────────────────────────────────────────────────────────────────
function member(uid, role, clientId) {
  return { uid, role, ...(clientId ? { clientId } : {}) };
}
function crewFields(uid) {
  const c = CREW[uid];
  return { displayName: c.name, email: c.email, ...(c.title ? { title: c.title } : {}) };
}

function task(id, subGroupId, projectId, clientId, title, status, assigneeUid, dueInDays, order, versions, clientVisible, extra = {}) {
  const t = {
    id, subGroupId, projectId, clientId, title, status, assigneeUid, dueInDays, order, versions, clientVisible,
    blockedReason: extra.blockedReason, deliveryNote: extra.deliveryNote,
    // Every versioned task's LATEST cut is watchable, from the id when the
    // caller doesn't name one (superseded cuts stay empty — core.mjs blanks
    // them on purpose, so the Iteration Room's no-media poster stays
    // demoable). Leaving this to each row is how t1/t14/t15 ended up with a
    // current cut that had no link at all.
    mediaUrl: extra.mediaUrl ?? (versions >= 1 ? cut(id, versions) : undefined),
  };
  // A feedback note on the latest version for versioned tasks (mirrors the old
  // seed's n1), plus any explicit notes passed in.
  if (versions >= 1 && !extra.notes) {
    t.notes = [{ authorUid: extra.noteAuthor ?? "u_pm", body: "Looking good — tighten the intro and check color grade consistency.", inDays: -1 }];
  } else if (extra.notes) {
    t.notes = extra.notes;
  }
  return t;
}

function del(id, clientId, projectId, subGroupId, subGroupName, typeId, name, status, clientVisible, order, versions, dueInDays, defaultAssignee, extra = {}) {
  const d = {
    id, clientId, projectId, subGroupId, subGroupName, typeId, name, status, clientVisible, order, versions, dueInDays, defaultAssignee,
    priority: extra.priority ?? "normal", skipStageIds: extra.skipStageIds, hero: extra.hero,
    // Every deliverable version is watchable — superseded cuts stay reviewable
    // in real workflows too — so derive the per-version URL from the id unless
    // the caller names one. Without this, a deliverable with versions but no
    // explicit mediaUrl (del_1) shipped `latestVersionLabel: "v2"` next to an
    // empty `latestVersionUrl`, and the portal's "Watch the latest cut" button
    // silently disappeared.
    mediaUrl: extra.mediaUrl ?? ((v) => cut(id, v)),
    notes: extra.notes,
    approvedBy: extra.approvedBy, approvedVia: extra.approvedVia, approvalNote: extra.approvalNote,
  };
  // Give an active, versioned deliverable one unresolved manager note unless
  // the caller supplied its own thread (the hero does).
  if (status === "active" && versions >= 1 && !extra.notes && !extra.hero) {
    d.notes = [{ authorUid: extra.noteAuthor ?? "u_pm", body: "Looking good — tighten the intro and check color grade consistency.", inDays: -1 }];
  }
  return d;
}

// 6–8 weeks (3–40 days ago) of completed standalone tasks, deterministic.
function history(rng, cut) {
  const WORK = [
    ["c_aurora", "p_summer", "sg_may", ["Reel — Behind the scenes", "Reel — Founder story", "Story cutdowns ×4", "Color pass — May reels", "Subtitles EN/ES", "Reel — Launch countdown"]],
    ["c_aurora", "p_summer", "sg_june", ["Reel — Summer drop", "Teaser 15s", "Teaser 6s bumpers", "Sound mix — June set", "Thumbnail set"]],
    ["c_aurora", "p_sizzle", "sg_hero", ["Hero film — assembly", "Hero film — fine cut", "Hero film — grade", "Hero film — mix"]],
    ["c_northwind", "p_q3", "sg_tiktok", ["TikTok — Unboxing", "TikTok — Day in the life", "TikTok — FAQ series ×3", "TikTok — Creator collab"]],
    ["c_northwind", "p_q3", "sg_gifs", ["Newsletter GIF — July", "Newsletter GIF — August", "Newsletter GIF — September"]],
  ];
  const crew = ["u_editor", "u_editor2", "u_pm"];
  const out = [];
  let n = 0;
  for (const [clientId, projectId, subGroupId, titles] of WORK) {
    for (const title of titles) {
      n++;
      const daysAgo = -(3 + Math.floor(rng() * 40));
      out.push({
        id: `hist_${String(n).padStart(2, "0")}`,
        subGroupId, projectId, clientId, title,
        status: "done", assigneeUid: crew[n % crew.length],
        dueInDays: daysAgo + 1, completedInDays: daysAgo, createdInDays: daysAgo - 5,
        order: 100 + n, versions: 0, clientVisible: true,
      });
    }
  }
  return out;
}
