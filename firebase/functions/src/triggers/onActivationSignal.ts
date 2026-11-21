import { logger } from "firebase-functions/v2";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { activationSignal } from "../partners/hooks.js";

// Clients and projects are created by the app straight in Firestore (rules-
// gated), so the only place the backend sees them is here. Each new one is a
// step toward a workspace's activation moment — a client, a project and an
// invite to someone else (BUSINESS_MODEL §7.2) — which the partner feed
// reports for attributed workspaces. The third step, an invite, is signalled
// from onInviteCreated. For a workspace with no attribution this costs one
// org-doc read and writes nothing.

async function signal(orgId: unknown, source: string): Promise<void> {
  if (typeof orgId !== "string" || !orgId) return;
  try {
    await activationSignal(orgId);
  } catch (err) {
    // Nothing to fail: the client/project already exists, and the next signal retries the stamp.
    logger.error("activation signal failed", { orgId, source, error: String(err) });
  }
}

export const onClientCreated = onDocumentCreated(
  { document: "clients/{clientId}", region: "us-east5" },
  (event) => signal(event.data?.get("orgId"), "client")
);

export const onProjectCreated = onDocumentCreated(
  { document: "projects/{projectId}", region: "us-east5" },
  (event) => signal(event.data?.get("orgId"), "project")
);
