import { FieldValue } from "firebase-admin/firestore";
import type { DocumentReference, Firestore, WriteBatch } from "firebase-admin/firestore";
import { PLAN_LIMITS } from "../plans.js";
import { DEFAULT_PIPELINE_STAGES } from "@pasdiu/shared";

// Workspace creation, shared by its two callers: POST /orgs (the signed-in
// user becomes the owner) and the partner API (the workspace is opened for
// someone else and has no owner until they accept the owner invite).

export interface NewOrgOwner {
  uid: string;
  displayName: string;
  email: string;
}

export interface NewOrg {
  name: string;
  /** null = no owner yet: no member doc, zero seats used, `ownerUid: null`. */
  owner: NewOrgOwner | null;
  /** Extra org-doc fields, written with the org (signupSource, partner blocks). */
  fields?: Record<string, unknown>;
  /** Further writes that must land atomically with the org (the owner invite). */
  also?: (batch: WriteBatch, orgRef: DocumentReference) => void;
}

const DEFAULT_DELIVERABLE_TYPES = [
  { name: "Long-form", weight: 15, order: 0 },
  { name: "Short", weight: 3, order: 1 },
  { name: "Clip", weight: 1, order: 2 },
];

/** Create a free-plan workspace with its usage doc and default deliverable types. */
export async function createOrg(db: Firestore, { name, owner, fields, also }: NewOrg): Promise<DocumentReference> {
  const orgRef = db.collection("orgs").doc();

  const batch = db.batch();
  batch.set(orgRef, {
    name,
    createdAt: FieldValue.serverTimestamp(),
    ownerUid: owner?.uid ?? null,
    ...fields,
    plan: "free",
    seatLimit: PLAN_LIMITS.free.seatLimit,
    clientLimit: PLAN_LIMITS.free.clientLimit,
    taskLimit: PLAN_LIMITS.free.taskLimit,
    deliverableLimit: PLAN_LIMITS.free.deliverableLimit,
    subscriptionStatus: "none",
    // Copied onto the org, which then owns it outright — see the note on
    // DEFAULT_PIPELINE_STAGES about why this is a seed, not a fallback.
    pipeline: { stages: [...DEFAULT_PIPELINE_STAGES] },
  });
  if (owner) {
    batch.set(
      db.doc(`users/${owner.uid}`),
      { displayName: owner.displayName, email: owner.email, createdAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    batch.set(orgRef.collection("members").doc(owner.uid), {
      uid: owner.uid,
      orgId: orgRef.id,
      orgName: name,
      displayName: owner.displayName,
      email: owner.email,
      role: "admin",
      joinedAt: FieldValue.serverTimestamp(),
    });
  }
  batch.set(orgRef.collection("usage").doc("current"), {
    seats: owner ? 1 : 0,
    activeClients: 0,
    activeTasks: 0,
    activeDeliverables: 0,
  });
  also?.(batch, orgRef);
  await batch.commit();

  // Seed default deliverable types for the new org.
  const typesBatch = db.batch();
  for (const dt of DEFAULT_DELIVERABLE_TYPES) {
    typesBatch.set(db.collection("deliverableTypes").doc(), { orgId: orgRef.id, ...dt });
  }
  await typesBatch.commit();

  return orgRef;
}
