import express from "express";
import { FieldValue, getFirestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { requireAuth } from "../helpers/auth.js";
import {
  ApiError,
  asyncHandler,
  userOf,
  displayNameOf,
  emailOf,
  requireManagerOf,
  MANAGER_ROLES,
  TEAM_ROLES,
} from "../helpers/apiErrors.js";
import { reconcileOrg } from "../helpers/reconcile.js";
import { sendInviteEmailFor } from "../helpers/inviteMail.js";
import { isLocalMailSkip } from "../helpers/mail.js";
import { createOrg } from "../helpers/orgCreate.js";
import { linkSignupFields, ownerAccepted, renamed } from "../partners/hooks.js";

export const orgsRouter = express.Router();

// ── Invite helpers ──────────────────────────────────────────────────────────

// Invites expire server-side (preview/GET/accept all 404 past expiresAt).
// A missing expiresAt means the invite predates expiry — still valid.
function inviteExpired(invite: FirebaseFirestore.DocumentData): boolean {
  const expiresAt = invite.expiresAt as { toMillis?: () => number } | undefined;
  return typeof expiresAt?.toMillis === "function" && expiresAt.toMillis() < Date.now();
}

/**
 * An owner invite: written by the partner API (never by a client — rules pin
 * `invitedBy` to the creating manager) for a workspace opened on someone's
 * behalf. Accepting it makes the invitee the workspace owner.
 */
function isOwnerInvite(invite: FirebaseFirestore.DocumentData): boolean {
  return invite.owner === true;
}

/** Mask an email for the public invite preview: "l•••@acme.com". */
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

/** Attribution slugs: a campaign id, a partner code, `instagram:bio`…
 * Lower-case, short, no spaces; anything else is dropped, never a 400. */
const SIGNUP_SOURCE_RE = /^[a-z0-9][a-z0-9:._-]{0,63}$/;
function signupSourceOf(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const slug = raw.trim().toLowerCase();
  return SIGNUP_SOURCE_RE.test(slug) ? slug : undefined;
}

// GET /orgs/:orgId/invites/:inviteId/preview — the ONLY unauthenticated route
// on this router (registered before requireAuth). The signed-out invite page
// uses it to show which workspace/role the link is for and a MASKED hint of
// the addressed email, so recipients sign up with the right account instead
// of discovering the mismatch after account creation. The unguessable invite
// id is the capability token; the full email is never exposed here.
orgsRouter.get(
  "/:orgId/invites/:inviteId/preview",
  asyncHandler(async (req, res) => {
    const { orgId, inviteId } = req.params;
    const db = getFirestore();
    const [orgSnap, inviteSnap] = await Promise.all([
      db.doc(`orgs/${orgId}`).get(),
      db.doc(`orgs/${orgId}/invites/${inviteId}`).get(),
    ]);
    const invite = inviteSnap.data();
    if (
      !orgSnap.exists || !invite || invite.status !== "pending" ||
      typeof invite.email !== "string" || inviteExpired(invite)
    ) {
      throw new ApiError(404, "Invite not found");
    }
    res.json({
      orgName: orgSnap.get("name"),
      role: invite.role,
      emailHint: maskEmail(invite.email),
      ...(isOwnerInvite(invite) ? { owner: true } : {}),
    });
  })
);

orgsRouter.use(requireAuth);

// GET /orgs/my-invites — returns all pending, non-expired invites addressed
// to the authenticated user's email. Used at login to surface invites without
// requiring the user to have the invite link. Collection-group query on
// `invites` — needs a composite index (email ASC, status ASC).
orgsRouter.get(
  "/my-invites",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const email = emailOf(user);
    const db = getFirestore();
    const snaps = await db
      .collectionGroup("invites")
      .where("email", "==", email)
      .where("status", "==", "pending")
      .get();

    // Collected in one pass that reads nothing, then resolved in batched reads
    // below. Resolving inline instead would be a sequential round-trip per
    // invite, and this list is fetched on the sign-in path.
    type Row = { orgId: string; inviteId: string; orgName: string; role: string; invitedBy: string };
    let rows: Row[] = [];

    for (const doc of snaps.docs) {
      // Path: orgs/{orgId}/invites/{inviteId}
      const orgId = doc.ref.parent.parent?.id;
      if (!orgId) continue;
      const data = doc.data();
      if (inviteExpired(data)) continue;

      rows.push({
        orgId,
        inviteId: doc.id,
        // Prefer the denormalized org name; the rest need the org doc.
        orgName: typeof data.orgName === "string" ? data.orgName : "",
        role: typeof data.role === "string" ? data.role : "",
        invitedBy: typeof data.invitedBy === "string" ? data.invitedBy : "",
      });
    }

    // Drop invitations to workspaces the caller is ALREADY in. An invite stays
    // 'pending' until someone acts on it, so joining by another route (a second
    // invite, a direct link) leaves the original behind — and the shell would
    // then offer to "join" a workspace the user is looking at. Accepting one is
    // harmless (accept short-circuits on an existing member doc), but it is a
    // confusing row that persists until the invite expires.
    //
    // Done BEFORE the name lookups so dropped rows cost nothing to resolve.
    // Results are keyed off each snapshot's own path (member docs are all named
    // {uid}, so the ORG is the distinguishing part) rather than by position in
    // the getAll response — nothing here should depend on that ordering.
    if (rows.length > 0) {
      const orgIds = [...new Set(rows.map((r) => r.orgId))];
      const memberSnaps = await db.getAll(
        ...orgIds.map((id) => db.doc(`orgs/${id}/members/${user.uid}`))
      );
      const alreadyMember = new Set(
        memberSnaps.filter((s) => s.exists).map((s) => s.ref.parent.parent?.id)
      );
      rows = rows.filter((r) => !alreadyMember.has(r.orgId));
    }

    const orgIdsToResolve = new Set(rows.filter((r) => !r.orgName).map((r) => r.orgId));
    const inviterRefs = new Map<string, string>(); // "orgId/uid" -> uid
    for (const r of rows) {
      if (r.invitedBy) inviterRefs.set(`${r.orgId}/${r.invitedBy}`, r.invitedBy);
    }

    const orgNames = new Map<string, string>();
    if (orgIdsToResolve.size > 0) {
      const orgSnaps = await db.getAll(...[...orgIdsToResolve].map((id) => db.doc(`orgs/${id}`)));
      for (const snap of orgSnaps) orgNames.set(snap.id, (snap.get("name") as string) || snap.id);
    }

    // Who sent it. An invitation reads as a message from a person, not from a
    // system — "Paula at Pasdiu Studio invited you" is what makes it
    // trustworthy enough to accept. The name comes from the inviter's MEMBER
    // doc, so it is the name they go by in that workspace. Empty string when
    // that doc is gone (they left the org): callers fall back to naming the
    // workspace alone rather than rendering a blank name.
    const inviterNames = new Map<string, string>();
    if (inviterRefs.size > 0) {
      const memberSnaps = await db.getAll(
        ...[...inviterRefs.keys()].map((k) => db.doc(`orgs/${k.split("/")[0]}/members/${k.split("/")[1]}`))
      );
      for (const snap of memberSnaps) {
        const name = snap.get("displayName");
        // Same "orgId/uid" key the rows are looked up by, rebuilt from the doc.
        if (typeof name === "string" && name) {
          inviterNames.set(`${snap.ref.parent.parent?.id}/${snap.id}`, name);
        }
      }
    }

    const invites = rows.map((row) => ({
      orgId: row.orgId,
      inviteId: row.inviteId,
      orgName: row.orgName || orgNames.get(row.orgId) || row.orgId,
      role: row.role,
      invitedByName: row.invitedBy
        ? inviterNames.get(`${row.orgId}/${row.invitedBy}`) ?? ""
        : "",
    }));

    res.json({ invites });
  })
);

// POST /orgs
orgsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 60) {
      throw new ApiError(400, "name must be a non-empty string of at most 60 characters");
    }
    // Attribution slug the client captured from `?src=` on its first landing
    // (a campaign id, a partner code). Written once, only ever counted
    // (mtmcya-dashboard metrics-plan.md §6); anything malformed is dropped.
    const signupSource = signupSourceOf(req.body?.signupSource);

    const db = getFirestore();
    const email = emailOf(user);
    // A partner link credits new customers only (the hub's decision 88): only
    // a user's FIRST workspace carries a link attribution. Anyone already a
    // member of a workspace (any role) is an existing user; their source is
    // still recorded, never credited.
    const firstWorkspace =
      !!signupSource &&
      (await db.collectionGroup("members").where("uid", "==", user.uid).limit(1).get()).empty;
    const orgRef = await createOrg(db, {
      name,
      owner: { uid: user.uid, displayName: displayNameOf(user), email },
      fields: {
        ...(signupSource ? { signupSource } : {}),
        // A `p-<code>` source is a partner's link: reported to the partner hub.
        ...(firstWorkspace ? linkSignupFields(signupSource, email) : {}),
      },
    });

    res.status(201).json({ orgId: orgRef.id });
  })
);

// PATCH /orgs/:orgId — rename (managers). The org name is denormalized onto
// every member doc (it powers the org switcher and membership lists), and
// clients may not touch member docs' orgName, so the rename and the fan-out
// happen here in chunked batches. Invites need no fan-out — the invite
// endpoint reads the org doc live.
const RENAME_COOLDOWN_MS = 5_000;

orgsRouter.patch(
  "/:orgId",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const { orgId } = req.params;
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 60) {
      throw new ApiError(400, "invalid_name");
    }

    const db = getFirestore();
    await requireManagerOf(db, orgId, user.uid);
    const orgRef = db.doc(`orgs/${orgId}`);
    const orgSnap = await orgRef.get();
    if (!orgSnap.exists) throw new ApiError(404, "org_not_found");

    // Rate-limit: reject if renamed less than 5 s ago.
    const lastRenamed = orgSnap.get("renamedAt");
    if (lastRenamed && typeof lastRenamed.toMillis === "function") {
      const elapsed = Date.now() - (lastRenamed.toMillis() as number);
      if (elapsed < RENAME_COOLDOWN_MS) {
        throw new ApiError(429, "rename_cooldown");
      }
    }

    // Fan-out to member docs in chunked batches (Firestore limit: 500 ops).
    const members = await orgRef.collection("members").get();
    const BATCH_LIMIT = 499; // reserve 1 slot for the org doc in the first batch
    const chunks: QueryDocumentSnapshot[][] = [];
    for (let i = 0; i < members.docs.length; i += BATCH_LIMIT) {
      chunks.push(members.docs.slice(i, i + BATCH_LIMIT));
    }

    // First batch: update org doc + first chunk of members.
    const firstBatch = db.batch();
    firstBatch.update(orgRef, {
      name,
      renamedAt: FieldValue.serverTimestamp(),
      renamedBy: user.uid,
      ...renamed(orgSnap),
    });
    for (const m of (chunks[0] ?? [])) firstBatch.update(m.ref, { orgName: name });
    await firstBatch.commit();

    // Remaining chunks (if any) in separate batches.
    for (const chunk of chunks.slice(1)) {
      const b = db.batch();
      for (const m of chunk) b.update(m.ref, { orgName: name });
      await b.commit();
    }

    res.json({ orgId, name });
  })
);

// GET /orgs/:orgId/invites/:inviteId
orgsRouter.get(
  "/:orgId/invites/:inviteId",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const { orgId, inviteId } = req.params;
    const db = getFirestore();
    const [orgSnap, inviteSnap] = await Promise.all([
      db.doc(`orgs/${orgId}`).get(),
      db.doc(`orgs/${orgId}/invites/${inviteId}`).get(),
    ]);
    const invite = inviteSnap.data();
    if (
      !orgSnap.exists || !invite || invite.status !== "pending" ||
      invite.email !== emailOf(user) || inviteExpired(invite)
    ) {
      throw new ApiError(404, "Invite not found");
    }
    res.json({
      orgName: orgSnap.get("name"),
      role: invite.role,
      email: invite.email,
      ...(isOwnerInvite(invite) ? { owner: true } : {}),
    });
  })
);

// POST /orgs/:orgId/invites/:inviteId/resend — managers re-send the invite
// email. Each resend is its own mail event with a fresh idempotency key (the
// original key would come back from the mailer as a duplicate, sending nothing).
// Here the email IS the action, so a mailer refusal surfaces as 503; with the
// mailer unconfigured locally (emulator/tests) it's a logged no-op, as before.
// Deployed (K_SERVICE), an unconfigured mailer is a real outage → 503 too.
orgsRouter.post(
  "/:orgId/invites/:inviteId/resend",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const { orgId, inviteId } = req.params;
    const db = getFirestore();
    await requireManagerOf(db, orgId, user.uid);
    const inviteSnap = await db.doc(`orgs/${orgId}/invites/${inviteId}`).get();
    const invite = inviteSnap.data();
    if (!invite || invite.status !== "pending" || inviteExpired(invite)) {
      throw new ApiError(404, "Invite not found");
    }
    const outcome = await sendInviteEmailFor(db, orgId, inviteId, invite, {
      resend: { by: user.uid, at: Date.now() },
    });
    if ("skipped" in outcome) {
      // Limits (helpers/mailLimits.ts) → 429 with a code the app translates.
      if (outcome.skipped === "cooldown") throw new ApiError(429, "resend_cooldown");
      if (outcome.skipped === "daily_limit") throw new ApiError(429, "invite_email_limit");
      // The only other skip left after the checks above: prod without APP_URL.
      throw new ApiError(503, "mail_unavailable");
    }
    const result = outcome.sent;
    if (!result.ok && !isLocalMailSkip(result)) {
      throw new ApiError(503, "mail_unavailable");
    }
    res.json({ queued: true });
  })
);

// POST /orgs/:orgId/invites/:inviteId/accept
orgsRouter.post(
  "/:orgId/invites/:inviteId/accept",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const { orgId, inviteId } = req.params;
    const db = getFirestore();
    const orgRef = db.doc(`orgs/${orgId}`);
    const inviteRef = db.doc(`orgs/${orgId}/invites/${inviteId}`);
    const memberRef = db.doc(`orgs/${orgId}/members/${user.uid}`);
    const usageRef = db.doc(`orgs/${orgId}/usage/current`);

    await db.runTransaction(async (tx) => {
      const [orgSnap, inviteSnap, memberSnap, usageSnap] = await Promise.all([
        tx.get(orgRef),
        tx.get(inviteRef),
        tx.get(memberRef),
        tx.get(usageRef),
      ]);
      if (memberSnap.exists) return; // already a member — idempotent success
      const invite = inviteSnap.data();
      if (
        !orgSnap.exists || !invite || invite.status !== "pending" ||
        invite.email !== emailOf(user) || inviteExpired(invite)
      ) {
        throw new ApiError(404, "Invite not found");
      }
      // Client-role invites are reviewers: unlimited and free on every plan,
      // so they neither consume a seat nor can be blocked by the seat gate.
      const takesSeat = TEAM_ROLES.includes(invite.role);
      const seatLimit = orgSnap.get("seatLimit");
      const seats = usageSnap.get("seats");
      if (
        takesSeat &&
        typeof seatLimit === "number" && seatLimit !== -1 &&
        typeof seats === "number" && seats >= seatLimit
      ) {
        throw new ApiError(409, "seat_limit");
      }
      const member: Record<string, unknown> = {
        uid: user.uid,
        orgId,
        orgName: orgSnap.get("name"),
        displayName: displayNameOf(user),
        email: emailOf(user),
        role: invite.role,
        joinedAt: FieldValue.serverTimestamp(),
        invitedBy: invite.invitedBy ?? null,
      };
      if (invite.clientId) member.clientId = invite.clientId;
      if (invite.title) member.title = invite.title;
      tx.set(memberRef, member);
      if (takesSeat) tx.update(usageRef, { seats: FieldValue.increment(1) });
      tx.update(inviteRef, { status: "accepted" });
      // The owner invite of a workspace nobody owns yet: the invitee takes it.
      if (isOwnerInvite(invite) && !orgSnap.get("ownerUid")) {
        tx.update(orgRef, { ownerUid: user.uid, ...ownerAccepted(orgSnap) });
      }
    });

    res.json({ orgId });
  })
);

// POST /orgs/:orgId/invites/:inviteId/decline
// The invitee refusing. Authorization is the same test accept uses — the
// invite must be addressed to THIS caller's email — so one person can never
// decline another's invitation.
//
// Declining is recorded rather than deleting the invite: a manager needs to
// tell "they said no" apart from "they haven't looked yet", and silently
// removing the row makes a refusal indistinguishable from one that was never
// sent. Terminal either way — the invite cannot be accepted afterwards, and a
// manager who wants to try again issues a new one.
orgsRouter.post(
  "/:orgId/invites/:inviteId/decline",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const { orgId, inviteId } = req.params;
    const db = getFirestore();
    const inviteRef = db.doc(`orgs/${orgId}/invites/${inviteId}`);

    await db.runTransaction(async (tx) => {
      const inviteSnap = await tx.get(inviteRef);
      const invite = inviteSnap.data();
      // Expiry is deliberately NOT a reason to refuse the write: declining an
      // invitation that has already lapsed is harmless and still records the
      // answer. Everything else mirrors accept's 404.
      if (!invite || invite.status !== "pending" || invite.email !== emailOf(user)) {
        throw new ApiError(404, "Invite not found");
      }
      tx.update(inviteRef, {
        status: "declined",
        declinedAt: FieldValue.serverTimestamp(),
      });
    });

    res.json({ declined: true });
  })
);

// DELETE /orgs/:orgId/members/:uid
orgsRouter.delete(
  "/:orgId/members/:uid",
  asyncHandler(async (req, res) => {
    const caller = userOf(req);
    const { orgId, uid } = req.params;
    const db = getFirestore();
    const orgRef = db.doc(`orgs/${orgId}`);
    const memberRef = db.doc(`orgs/${orgId}/members/${uid}`);
    const usageRef = db.doc(`orgs/${orgId}/usage/current`);

    await db.runTransaction(async (tx) => {
      const orgSnap = await tx.get(orgRef);
      if (!orgSnap.exists) throw new ApiError(404, "Org not found");
      if (orgSnap.get("ownerUid") === uid) throw new ApiError(409, "The org owner cannot be removed");
      if (uid !== caller.uid) {
        const callerSnap = await tx.get(db.doc(`orgs/${orgId}/members/${caller.uid}`));
        if (!callerSnap.exists || !MANAGER_ROLES.includes(callerSnap.get("role"))) {
          throw new ApiError(403, "Managers only");
        }
      }
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists) throw new ApiError(404, "Member not found");
      tx.delete(memberRef);
      // Mirror the accept path: only team members ever incremented `seats`,
      // so only they decrement it. Removing a reviewer must not free a seat.
      if (TEAM_ROLES.includes(memberSnap.get("role"))) {
        tx.update(usageRef, { seats: FieldValue.increment(-1) });
      }
    });

    res.status(204).send();
  })
);

// POST /orgs/:orgId/reconcile
orgsRouter.post(
  "/:orgId/reconcile",
  asyncHandler(async (req, res) => {
    const user = userOf(req);
    const { orgId } = req.params;
    const db = getFirestore();
    await requireManagerOf(db, orgId, user.uid);
    const orgSnap = await db.doc(`orgs/${orgId}`).get();
    if (!orgSnap.exists) throw new ApiError(404, "Org not found");
    res.json(await reconcileOrg(orgId));
  })
);
