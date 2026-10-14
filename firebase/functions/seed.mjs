// Seed the Auth + Firestore emulators with a deterministic DEMO PROFILE.
//
//   Run the emulators first (npm run emulators in firebase/), then:
//   npm run seed                        (from firebase/) — the default profile
//   npm run seed -- --profile wedding-films
//   npm run seed -- --all               (every profile, each its own workspace)
//   npm run seed -- --locale es --profile podcast-network
//
// This file is a THIN CLI WRAPPER. All the data lives in the side-effect-free
// module under ./seed/ — `seedDemoProfile({ db, auth, profile, now, timezone,
// locale })`, which takes a live db/auth and returns a MANIFEST. That same
// function is what the marketing demo recorder and the Vitest suite call, so
// there is exactly one definition of each profile.
//
// Idempotent: fixed, workspace-namespaced ids + set(), so re-running overwrites
// rather than duplicating. Requires NO credentials — the emulator project id is
// `demo-app`, which runs fully offline.
//
// Backward-compatible: the DEFAULT profile `aurora-studio` reproduces the
// original dataset exactly — orgs `o_pasdiu` + `o_northlight`, with `u_editor`
// a contractor in BOTH — so the multi-tenant scenario and the e2e tests that
// depend on those ids keep working unchanged.
import admin from "firebase-admin";
import { seedDemoProfile, PROFILE_NAMES } from "./seed/core.mjs";
import { PASSWORD } from "./seed/lib.mjs";

// Point the Admin SDK at the emulators (defaults match firebase.json).
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";

admin.initializeApp({ projectId: "demo-app" });
const db = admin.firestore();
const auth = admin.auth();

// ── argv parsing (no deps) ────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = { profile: null, all: false, locale: "en", timezone: "America/New_York" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") out.all = true;
    else if (a === "--profile") out.profile = argv[++i];
    else if (a.startsWith("--profile=")) out.profile = a.slice("--profile=".length);
    else if (a === "--locale") out.locale = argv[++i];
    else if (a.startsWith("--locale=")) out.locale = a.slice("--locale=".length);
    else if (a === "--timezone") out.timezone = argv[++i];
    else if (a.startsWith("--timezone=")) out.timezone = a.slice("--timezone=".length);
    else if (a === "--help" || a === "-h") out.help = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  console.log(`Usage: node seed.mjs [--profile <name>] [--all] [--locale en|es] [--timezone <IANA>]

Profiles: ${PROFILE_NAMES.join(", ")}
Default:  aurora-studio (the original o_pasdiu + o_northlight multi-tenant scenario)`);
  process.exit(0);
}

// A single `now` for the whole run so --all is internally consistent.
const now = Date.now();

const toSeed = args.all ? PROFILE_NAMES : [args.profile ?? "aurora-studio"];

const manifests = {};
for (const profile of toSeed) {
  const manifest = await seedDemoProfile({ db, auth, profile, now, timezone: args.timezone, locale: args.locale });
  manifests[profile] = manifest;

  console.log(`\n✔ Seeded profile '${profile}' → workspace(s): ${manifest.workspaces.map((w) => `${w.name} (${w.id})`).join(", ")}`);
  const logins = Object.entries(manifest.logins).map(([role, l]) => `${role}=${l.email}`).join("  ");
  console.log(`  logins (password ${PASSWORD}):  ${logins}`);
  if (manifest.sharedEditorUid) console.log(`  shared editor uid: ${manifest.sharedEditorUid} (holds a seat in several workspaces → org switcher)`);
  if (manifest.hero) console.log(`  hero deliverable: ${manifest.hero.id} — ${manifest.hero.approvalState}, ${manifest.hero.openCommentCount} open comment(s)`);
}

// The full manifest set as JSON — the demo recorder consumes this from stdout.
console.log("\n--- MANIFEST ---");
console.log(JSON.stringify(args.all ? manifests : manifests[toSeed[0]], null, 2));

process.exit(0);
