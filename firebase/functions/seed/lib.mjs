// Shared, side-effect-free infrastructure for the demo-profile seed.
//
// NOTHING here touches firebase-admin, process.env, or the clock at import
// time. The orchestrator (core.mjs) and each profile take `db`/`auth` and a
// `now` instant from the caller, so the exact same code seeds the emulator
// from the CLI (seed.mjs), the marketing demo recorder, and the Vitest suite —
// and always produces byte-identical data for the same inputs.
import { TASK_STATUSES } from "@pasdiu/shared";

export const PASSWORD = "pasdiu123";

// ── Deterministic PRNG ──────────────────────────────────────────────────────
// A tiny linear-congruential generator (the same recurrence the marketing
// touch-up used), seeded per profile. Deterministic across machines and Node
// versions — Math.random() is neither, so it must never appear in a profile.
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ── Date helpers (all relative to the injected `now`) ────────────────────────
export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;

/** A clock bound to one `now` instant — every date a profile emits comes from here. */
export function makeClock(now) {
  const base = now instanceof Date ? now.getTime() : Number(now);
  return {
    now: () => new Date(base),
    /** `base + n days` as a true instant (createdAt, completedAt, session times). */
    days: (n) => new Date(base + n * DAY_MS),
    /** `base + n days + h hours`. */
    at: (n, h = 0) => new Date(base + n * DAY_MS + h * HOUR_MS),
    baseMs: base,
  };
}

// ── Id convention ────────────────────────────────────────────────────────────
// Every id a profile emits is FIXED (so re-running set()s over the same doc
// instead of duplicating — idempotency per workspace) and carries its own
// workspace prefix, so two profiles seeded side by side (`--all`) never
// collide: `c_bly`, `del_tf_ep01`, `sg_c_lumen_m1`. Stage-task ids follow the
// batch endpoint's deterministic form, `${deliverableId}_${stageId}`, which
// core.mjs derives — a profile never spells one out.

// ── Plan limit blocks (mirror shared/src/plans.ts PLAN_LIMITS) ────────────────
// Duplicated as plain objects on purpose: the seed writes the billing block
// with the Admin SDK (rules treat it as server-only), and these are exactly
// the numbers org-creation copies from PLAN_LIMITS.
export const PLAN_BLOCKS = {
  free: { plan: "free", seatLimit: 3, clientLimit: 3, taskLimit: 500, deliverableLimit: 50, subscriptionStatus: "none" },
  studio: { plan: "studio", seatLimit: 20, clientLimit: -1, taskLimit: 10000, deliverableLimit: 2000, subscriptionStatus: "active" },
  agency: { plan: "agency", seatLimit: -1, clientLimit: -1, taskLimit: -1, deliverableLimit: -1, subscriptionStatus: "active" },
};

// A done task is one the Ledger/Analytics count as finished — must stay in
// lockstep with app/src/lib/status.ts DONE_STATUSES.
export const DONE_STATUSES = ["done", "approved", "delivered"];
export function isDoneStatus(s) {
  return DONE_STATUSES.includes(s);
}

// The non-terminal ("open") statuses the Analytics workload chart queries with
// `status in`. DERIVED exactly as counters.ts derives it, off the shared
// TASK_STATUSES list, so adding a status there carries through here instead of
// leaving a third hand-maintained copy to drift. Everything that needs this
// set — core.mjs's manifest math and the Vitest suite — imports it from here.
export const ACTIVE_STATUSES = TASK_STATUSES.filter((s) => !isDoneStatus(s));

// ── Batched writer ────────────────────────────────────────────────────────────
// Collects set() ops and flushes them in <=400-op chunks (Firestore caps a
// batch at 500). Every profile writes through one of these so a big workspace
// (social-agency's ~120 deliverables) can't blow the batch limit.
export function makeWriter(db) {
  const ops = [];
  return {
    set(ref, data) {
      ops.push({ ref, data });
    },
    doc(path, data) {
      ops.push({ ref: db.doc(path), data });
    },
    count: () => ops.length,
    async flush() {
      const CHUNK = 400;
      for (let i = 0; i < ops.length; i += CHUNK) {
        const batch = db.batch();
        for (const op of ops.slice(i, i + CHUNK)) batch.set(op.ref, op.data);
        await batch.commit();
      }
      ops.length = 0;
    },
  };
}

// ── Auth user upsert (idempotent) ─────────────────────────────────────────────
export async function upsertAuthUser(auth, { uid, email, name }) {
  const props = { email, password: PASSWORD, displayName: name, emailVerified: true };
  try {
    await auth.createUser({ uid, ...props });
    return;
  } catch (e) {
    if (e.code !== "auth/uid-already-exists" && e.code !== "auth/email-already-exists") throw e;
  }
  // The account already exists, so update it in place. But `email-already-
  // exists` does NOT imply the uid matches: the email may be held by a
  // DIFFERENT uid — a stale record, since the Auth emulator's store outlives a
  // Firestore wipe (clearFirestore() clears only Firestore). updateUser(uid)
  // would then fail with `auth/user-not-found`, which names the wrong problem
  // and sends the reader looking for a missing user rather than a duplicate
  // email. Find out who holds it and say so.
  const holder = await auth.getUserByEmail(email).catch(() => null);
  if (holder && holder.uid !== uid) {
    throw new Error(
      `seed: ${email} is already held by uid '${holder.uid}', but this profile expects '${uid}'. ` +
        "Restart the Auth emulator (or delete that user) and re-seed.",
    );
  }
  await auth.updateUser(uid, props);
}
