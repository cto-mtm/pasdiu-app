import type { Firestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { renderInviteEmail } from "../email/inviteEmail.js";
import { appUrl } from "./stripe.js";
import { isLocalMailSkip, sendMail, type SendMailResult } from "./mail.js";
import { releaseInviteEmail, reserveInviteEmail, type InviteEmailLimit } from "./mailLimits.js";

// Invite → email pipeline (the core of the onInviteCreated trigger in
// src/index.ts, kept as a plain exported function so it's directly testable
// against the emulator — same pattern as reconcileOrg; see docs/testing.md).

/** Raw orgs/{orgId}/invites/{inviteId} doc data (untrusted shape). */
export interface InviteDocData {
  email?: unknown;
  role?: unknown;
  status?: unknown;
  locale?: unknown;
  invitedBy?: unknown;
  orgName?: unknown; // optional denormalized org name (not written today)
  owner?: unknown; // true on a partner-API owner invite (no invitedBy)
}

/**
 * Sender identity owner invites count against (helpers/mailLimits.ts): they
 * have no inviting manager, so every partner-opened workspace shares this
 * one per-sender daily cap.
 */
export const OWNER_INVITE_SENDER = "partner-api";

export interface InviteEmailOptions {
  /**
   * Set by the resend endpoint: who is resending (counts against THEIR daily
   * cap) and when. A resend is a new mail event, so it gets its own
   * idempotency key — reusing the original one would just come back as a
   * `duplicate` and send nothing — and is subject to the resend cooldown.
   */
  resend?: { by: string; at: number };
}

export type InviteEmailSkip = "not_pending" | "no_email" | "no_app_url" | InviteEmailLimit;

export type InviteEmailOutcome = { skipped: InviteEmailSkip } | { sent: SendMailResult };

/**
 * Send the invite email for a pending invite: renders the localized email
 * (invite.locale, 'en' fallback) and hands it to mtmcya-mailer under the
 * idempotency key `invite-{orgId}-{inviteId}`, so trigger retries/replays are
 * deduplicated by the mailer. Replies go to the inviting manager.
 *
 * Skips (no send) for a non-pending invite — revoked/accepted docs must never
 * email — no usable email address, deployed without APP_URL, or a hit limit
 * (helpers/mailLimits.ts). Never throws on mail failures (sendMail doesn't).
 */
export async function sendInviteEmailFor(
  db: Firestore,
  orgId: string,
  inviteId: string,
  invite: InviteDocData,
  { resend }: InviteEmailOptions = {}
): Promise<InviteEmailOutcome> {
  if (invite.status !== "pending") {
    logger.warn("invite email skipped: status is not pending", { orgId, inviteId, status: invite.status });
    return { skipped: "not_pending" };
  }
  const to = typeof invite.email === "string" ? invite.email : "";
  if (!to) {
    logger.warn("invite email skipped: no valid email address on invite doc", { orgId, inviteId });
    return { skipped: "no_email" };
  }

  // Deployed Functions (K_SERVICE is Cloud Run's marker — absent in the
  // emulator and in tests) with no APP_URL would email a dead
  // http://localhost:5173 link (appUrl()'s dev fallback). Skip the send and
  // log loudly instead — managers can still copy the link, and re-creating
  // (or resending) the invite after setting APP_URL sends normally.
  if (process.env.K_SERVICE && !process.env.APP_URL) {
    logger.error("invite email skipped: APP_URL is not set in production", {
      orgId,
      inviteId,
      K_SERVICE: process.env.K_SERVICE,
    });
    return { skipped: "no_app_url" };
  }

  // invitedBy is pinned to the creator's uid by firestore.rules. An owner
  // invite (Admin SDK write by the partner API) has none.
  const invitedBy = typeof invite.invitedBy === "string" ? invite.invitedBy : "";
  const owner = invite.owner === true;

  // Org name: prefer denormalized data on the invite, else read the org doc.
  // Inviter: replies to a no-reply@ sender bounce, so route them to the
  // manager who sent the invite (users/{uid} is identity-only: email lives there).
  const [orgSnap, inviterSnap] = await Promise.all([
    typeof invite.orgName === "string" && invite.orgName ? null : db.doc(`orgs/${orgId}`).get(),
    invitedBy ? db.doc(`users/${invitedBy}`).get() : null,
  ]);
  let orgName = typeof invite.orgName === "string" ? invite.orgName : "";
  if (orgSnap) {
    const name = orgSnap.get("name") as unknown;
    orgName = typeof name === "string" && name ? name : orgId;
  }
  const inviterEmail = inviterSnap?.get("email") as unknown;
  const replyTo = typeof inviterEmail === "string" && inviterEmail.includes("@") ? inviterEmail : undefined;

  // Same origin the billing redirects use (APP_URL, localhost:5173 in dev);
  // the route is the app's invite-accept page (see app/src/router).
  const inviteUrl = `${appUrl()}/invite/${orgId}/${inviteId}`;

  const rendered = renderInviteEmail({
    orgName,
    role: typeof invite.role === "string" ? invite.role : "",
    inviteUrl,
    locale: typeof invite.locale === "string" ? invite.locale : undefined,
    owner,
  });
  const idempotencyKey = resend
    ? `invite-${orgId}-${inviteId}-resend-${resend.at}`
    : `invite-${orgId}-${inviteId}`;

  // Reserve last, so nothing but the send sits between reserve and release.
  const reserved = await reserveInviteEmail(db, {
    orgId,
    inviteId,
    senderUid: resend ? resend.by : invitedBy || (owner ? OWNER_INVITE_SENDER : ""),
    resend: !!resend,
    now: resend?.at,
  });
  if (reserved.limit) {
    logger.warn("invite email skipped: limit reached", { orgId, inviteId, limit: reserved.limit });
    return { skipped: reserved.limit };
  }

  const result = await sendMail({ to, ...rendered, replyTo, kind: "invite", idempotencyKey });
  if (!result.ok && !isLocalMailSkip(result)) {
    logger.warn("invite email not sent", { orgId, inviteId, status: result.status, error: result.error });
    // The email never went out: lift the cooldown stamp and flag the row.
    // Best-effort — the caller's outcome must not depend on this write.
    await releaseInviteEmail(db, orgId, inviteId, reserved.reservation).catch((err: unknown) =>
      logger.error("invite email release failed", { orgId, inviteId, error: String(err) })
    );
  }
  return { sent: result };
}
