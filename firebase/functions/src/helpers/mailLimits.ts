import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";

// Invite-email limits. Invites are the one mail path where a user picks the
// recipient, and both org creation and client-role invites are free and
// unlimited — so without these, a throwaway workspace could send unlimited
// mail from no-reply@pasdiu.com. That burns the project's mailer quota
// (1000/day, shared by every Pasdiu email) and the SES reputation every MTM
// brand shares (docs/mtmcya-mailer.md → "Don't").
//
// Counters live in mailQuota/{scope}-{id}-{YYYY-MM-DD} (UTC day, matching the
// mailer's own quota day). The collection has no rules match block, so it is
// functions-only by default deny; `expireAt` lets a Firestore TTL policy
// (firestore.indexes.json) delete old counters.

/** Invite emails one workspace may send per UTC day (creates + resends). */
export const ORG_DAILY_INVITE_EMAILS = 50;
/** Invite emails one person may send per UTC day across all their workspaces. */
export const USER_DAILY_INVITE_EMAILS = 100;
/** Minimum gap between emails for the same invite before a resend is allowed. */
export const INVITE_RESEND_COOLDOWN_MS = 10 * 60 * 1000;

const COUNTER_TTL_MS = 2 * 24 * 60 * 60 * 1000;

export type InviteEmailLimit = "daily_limit" | "cooldown";

/** A granted reservation: what releaseInviteEmail needs to undo the stamp. */
export interface InviteEmailReservation {
  stampedAt: Timestamp;
  previousEmailedAt: Timestamp | null;
}

/**
 * Atomically reserve one invite email: checks the resend cooldown (resends
 * only — measured from the invite's last email, including the original) and
 * the org + sender daily caps, then counts the email and stamps the invite's
 * `lastEmailedAt`. Returns `{ limit }` when a limit was hit, else the
 * reservation (pass it to releaseInviteEmail if the send then fails).
 *
 * Reserve BEFORE sending and never await the email inside the transaction
 * (docs/mtmcya-mailer.md); a send that then fails still used its counter
 * slot, which errs on the side of sending less.
 */
export async function reserveInviteEmail(
  db: Firestore,
  {
    orgId,
    inviteId,
    senderUid,
    resend,
    now = Date.now(),
  }: { orgId: string; inviteId: string; senderUid: string; resend: boolean; now?: number }
): Promise<{ limit: InviteEmailLimit } | { limit: null; reservation: InviteEmailReservation }> {
  const day = new Date(now).toISOString().slice(0, 10);
  const orgRef = db.doc(`mailQuota/org-${orgId}-${day}`);
  const userRef = senderUid ? db.doc(`mailQuota/user-${senderUid}-${day}`) : null;
  const inviteRef = db.doc(`orgs/${orgId}/invites/${inviteId}`);

  return db.runTransaction(async (tx) => {
    const [orgSnap, userSnap, inviteSnap] = await Promise.all([
      tx.get(orgRef),
      userRef ? tx.get(userRef) : null,
      tx.get(inviteRef),
    ]);

    const last = inviteSnap.get("lastEmailedAt") as unknown;
    const previousEmailedAt = last instanceof Timestamp ? last : null;
    if (resend && previousEmailedAt && now - previousEmailedAt.toMillis() < INVITE_RESEND_COOLDOWN_MS) {
      return { limit: "cooldown" as const };
    }
    const orgCount = (orgSnap.get("count") as number | undefined) ?? 0;
    const userCount = (userSnap?.get("count") as number | undefined) ?? 0;
    if (orgCount >= ORG_DAILY_INVITE_EMAILS || userCount >= USER_DAILY_INVITE_EMAILS) {
      // The creation email has no caller to tell, so flag the invite instead:
      // the app's pending-invite row shows "Email not sent" (copy the link).
      // A resend gets its 429 directly and leaves the doc alone.
      if (!resend && inviteSnap.exists) tx.update(inviteRef, { emailSkipped: "daily_limit" });
      return { limit: "daily_limit" as const };
    }

    const stampedAt = Timestamp.fromMillis(now);
    const expireAt = Timestamp.fromMillis(now + COUNTER_TTL_MS);
    tx.set(orgRef, { count: FieldValue.increment(1), expireAt }, { merge: true });
    if (userRef) tx.set(userRef, { count: FieldValue.increment(1), expireAt }, { merge: true });
    if (inviteSnap.exists) {
      tx.update(inviteRef, { lastEmailedAt: stampedAt, emailSkipped: FieldValue.delete() });
    }
    return { limit: null, reservation: { stampedAt, previousEmailedAt } };
  });
}

/**
 * Undo a reservation's effect on the invite after the send failed: restore
 * the previous `lastEmailedAt` (so the cooldown doesn't block a retry of an
 * email that never went out) and flag `emailSkipped: "send_failed"` (so the
 * row shows "Email not sent"). The counter slot stays spent on purpose.
 * No-op if another send stamped the invite since — that one owns it now.
 */
export async function releaseInviteEmail(
  db: Firestore,
  orgId: string,
  inviteId: string,
  { stampedAt, previousEmailedAt }: InviteEmailReservation
): Promise<void> {
  const inviteRef = db.doc(`orgs/${orgId}/invites/${inviteId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(inviteRef);
    const current = snap.get("lastEmailedAt") as unknown;
    if (!snap.exists || !(current instanceof Timestamp) || !current.isEqual(stampedAt)) return;
    tx.update(inviteRef, {
      lastEmailedAt: previousEmailedAt ?? FieldValue.delete(),
      emailSkipped: "send_failed",
    });
  });
}
