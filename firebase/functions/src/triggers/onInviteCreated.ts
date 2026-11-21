import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { sendInviteEmailFor } from "../helpers/inviteMail.js";
import { activationSignal } from "../partners/hooks.js";

// NOTE: this function needs no secrets — mtmcya-mailer authenticates it by the
// runtime service account's Google ID token (MAILER_URL in functions/.env; see
// docs/mtmcya-mailer.md).

// Invite email: when a manager creates an invite (client-side write, gated by
// firestore.rules), render the localized email and send it through
// mtmcya-mailer (see README "Invite emails"). Thin wrapper — the logic lives
// in helpers/inviteMail.ts as a plain function so integration tests call it
// directly (docs/testing.md). Logs carry ids only — never the recipient.
export const onInviteCreated = onDocumentCreated(
  {
    document: "orgs/{orgId}/invites/{inviteId}",
    region: "us-east5",
  },
  async (event) => {
    if (!event.data) {
      logger.warn("onInviteCreated fired with no event data");
      return;
    }
    const { orgId, inviteId } = event.params;
    try {
      const outcome = await sendInviteEmailFor(getFirestore(), orgId, inviteId, event.data.data());
      if ("sent" in outcome && outcome.sent.ok && "mailId" in outcome.sent) {
        logger.info("invite email queued", { orgId, inviteId, mailId: outcome.sent.mailId });
      }
    } catch (err) {
      // Only Firestore reads can throw here (sendMail never does); the invite
      // itself already exists, so there is nothing to fail — log and move on.
      logger.error("invite email failed with exception", { orgId, inviteId, error: String(err) });
    }
    // Inviting someone is one of the three steps of a workspace's activation
    // moment (see triggers/onActivationSignal.ts for the other two).
    try {
      await activationSignal(orgId);
    } catch (err) {
      logger.error("activation signal failed", { orgId, source: "invite", error: String(err) });
    }
  }
);
