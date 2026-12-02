import { createHash } from "node:crypto";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import type { DocumentSnapshot, Firestore, WriteBatch } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { PARTNER_PRODUCT_ID, ProductAccount } from "@pasdiu/shared";
import type { CreateAccountRequest } from "@pasdiu/shared";
import { ApiError } from "../helpers/apiErrors.js";
import { OWNER_INVITE_SENDER, sendInviteEmailFor } from "../helpers/inviteMail.js";
import { isLocalMailSkip } from "../helpers/mail.js";
import { createOrg } from "../helpers/orgCreate.js";
import type { BillingInterval } from "../helpers/stripe.js";
import { PAID_PLANS } from "../plans.js";
import type { PaidPlanId } from "../plans.js";

// Attributed workspaces: opening one for a partner's customer, its owner
// invite, the accounts feed, and the fields the feed reports.
//
// An attributed org carries two extra blocks on its org doc:
//   attribution — who it belongs to, written once at creation and never again
//   partner     — what only the feed needs (see PartnerBlock)
// An org without `attribution` is none of the hub's business: every function
// here that reacts to a product event does nothing for it.

/** Feed page size (contract §5). */
export const FEED_PAGE = 500;

/** A link signup that has not paid yet is reported on this plan. */
const ENTRY_PAID_PLAN: PaidPlanId = PAID_PLANS[0];

/** `signupSource` values with this prefix are partner codes (`p-<code>`). */
const PARTNER_SOURCE_PREFIX = "p-";

/** Owner invites live as long as team invites do (app: stores/data/invites.ts). */
const OWNER_INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * An owner invite nobody accepted this long after it was created has lapsed
 * (the hub's decisions 72 and 89, register row F16): opening a workspace must
 * not reserve a customer who never answered. Counted from `createdAt`, so a
 * resend renews the link's expiry but never the hold. A lapsed invite no
 * longer counts as "email already exists", cannot be resent, and is closed
 * (with its workspace reported lapsed) when an account is opened for that
 * email again. Until then a late acceptance is still honoured (contract §3).
 */
const OWNER_INVITE_LAPSE_MS = 14 * 24 * 60 * 60 * 1000;

function hasLapsed(invite: DocumentSnapshot, now: number): boolean {
  const createdAt = invite.get("createdAt") as Timestamp | undefined;
  return createdAt instanceof Timestamp && createdAt.toMillis() <= now - OWNER_INVITE_LAPSE_MS;
}

/**
 * Language of the owner-invite email. The wire carries no locale; partner-opened
 * workspaces come from field sales in Spanish-speaking markets.
 */
const OWNER_INVITE_LOCALE = "es";

/** The `partner` block of an attributed org doc. */
interface PartnerBlock {
  /** Plan the partner opened it for, then the plan last paid for. null on an unpaid link signup. */
  plan: PaidPlanId | null;
  ownerEmailHash: string;
  /** The owner invite under orgs/{id}/invites; null on a link signup. */
  ownerInviteId: string | null;
  ownerAcceptedAt: Timestamp | null;
  activatedAt: Timestamp | null;
  firstPaidAt: Timestamp | null;
  /** Interval of the last collected payment. */
  interval: BillingInterval | null;
  /** End of the paid period, moved by collected payments (not by Stripe's renewal clock). */
  periodEnd: Timestamp | null;
  canceledAt: Timestamp | null;
  /** Set when the owner invite lapsed unaccepted and the email was reused (canceledAt is set with it). */
  lapsedAt?: Timestamp;
  updatedAt: Timestamp;
}

function emailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export function isAttributed(org: DocumentSnapshot): boolean {
  return org.exists && org.get("attribution") !== undefined;
}

function newPartnerBlock(over: Pick<PartnerBlock, "plan" | "ownerEmailHash" | "ownerInviteId"> & { accepted: boolean }) {
  const { accepted, ...fields } = over;
  return {
    ...fields,
    ownerAcceptedAt: accepted ? FieldValue.serverTimestamp() : null,
    activatedAt: null,
    firstPaidAt: null,
    interval: null,
    periodEnd: null,
    canceledAt: null,
    updatedAt: FieldValue.serverTimestamp(),
  };
}

// ── What the product tells the module (re-exported by hooks.ts) ─────────────

/**
 * Org-doc fields for a self-serve signup. `{}` unless the signup came from a
 * partner's link (`?src=p-<code>`), which stamps it as a `link` attribution.
 */
export function linkSignupFields(signupSource: string | undefined, ownerEmail: string): Record<string, unknown> {
  if (!signupSource?.startsWith(PARTNER_SOURCE_PREFIX)) return {};
  const partnerCode = signupSource.slice(PARTNER_SOURCE_PREFIX.length);
  if (!partnerCode) return {};
  return {
    attribution: {
      source: "link",
      partnerId: null,
      managerId: null,
      partnerCode,
      campaign: null,
      attributedAt: FieldValue.serverTimestamp(),
    },
    partner: newPartnerBlock({ plan: null, ownerEmailHash: emailHash(ownerEmail), ownerInviteId: null, accepted: true }),
  };
}

/** Org-doc fields to write when the owner accepts the owner invite. */
export function ownerAccepted(org: DocumentSnapshot): Record<string, unknown> {
  if (!isAttributed(org)) return {};
  return {
    "partner.ownerAcceptedAt": FieldValue.serverTimestamp(),
    "partner.updatedAt": FieldValue.serverTimestamp(),
  };
}

/** Org-doc fields to write when the workspace is renamed (the feed reports the name). */
export function renamed(org: DocumentSnapshot): Record<string, unknown> {
  return isAttributed(org) ? { "partner.updatedAt": FieldValue.serverTimestamp() } : {};
}

/**
 * Org-doc fields to write with a Stripe billing change: the subscription moved
 * to another paid plan, or ended. `{}` when nothing the feed reports changed.
 */
export function billingChanged(
  org: DocumentSnapshot,
  change: { plan?: PaidPlanId; canceled?: boolean }
): Record<string, unknown> {
  if (!isAttributed(org)) return {};
  const updates: Record<string, unknown> = {};
  // Before the first payment the reported plan stays the one it was opened for.
  if (change.plan && org.get("partner.firstPaidAt") && org.get("partner.plan") !== change.plan) {
    updates["partner.plan"] = change.plan;
  }
  if (change.canceled) updates["partner.canceledAt"] = FieldValue.serverTimestamp();
  if (Object.keys(updates).length > 0) updates["partner.updatedAt"] = FieldValue.serverTimestamp();
  return updates;
}

/** Org-doc fields to write with a collected payment on an attributed org. */
export function paymentCollectedFields(
  org: DocumentSnapshot,
  payment: { plan: PaidPlanId; interval: BillingInterval; paidAt: Timestamp; periodEnd: Timestamp | null },
  now: Timestamp
): Record<string, unknown> {
  const current = org.get("partner.periodEnd") as Timestamp | null | undefined;
  const periodEnd =
    payment.periodEnd && (!current || payment.periodEnd.toMillis() > current.toMillis()) ? payment.periodEnd : current ?? null;
  return {
    "partner.plan": payment.plan,
    "partner.interval": payment.interval,
    "partner.firstPaidAt": org.get("partner.firstPaidAt") ?? payment.paidAt,
    "partner.periodEnd": periodEnd,
    "partner.canceledAt": null,
    "partner.updatedAt": now,
  };
}

/** Org-doc fields to write when the payment for the current period is refunded in full. */
export function paidPeriodEndedFields(now: Timestamp): Record<string, unknown> {
  return { "partner.periodEnd": now, "partner.canceledAt": now, "partner.updatedAt": now };
}

/**
 * Something that counts toward activation happened in the org (a client, a
 * project or an invite was created). Pasdiu's activation moment is the one in
 * BUSINESS_MODEL §7.2: the workspace has at least one client, one project and
 * one invite to another person. Stamped once.
 */
export async function activationSignal(orgId: string): Promise<void> {
  const db = getFirestore();
  const orgRef = db.doc(`orgs/${orgId}`);
  const org = await orgRef.get();
  if (!isAttributed(org) || org.get("partner.activatedAt")) return;

  const [clients, projects, invites] = await Promise.all([
    db.collection("clients").where("orgId", "==", orgId).limit(1).get(),
    db.collection("projects").where("orgId", "==", orgId).limit(1).get(),
    // Two is enough to see past the one owner invite an org can have.
    orgRef.collection("invites").limit(2).get(),
  ]);
  const invitedSomeone = invites.docs.some((invite) => invite.get("owner") !== true);
  if (clients.empty || projects.empty || !invitedSomeone) return;

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(orgRef);
    if (!isAttributed(fresh) || fresh.get("partner.activatedAt")) return;
    tx.update(orgRef, {
      "partner.activatedAt": FieldValue.serverTimestamp(),
      "partner.updatedAt": FieldValue.serverTimestamp(),
    });
  });
  logger.info("partner account activated", { orgId });
}

// ── The partner API's own calls ─────────────────────────────────────────────

/** The attributed org behind an account id, or 404. */
export async function attributedOrg(db: Firestore, accountId: string): Promise<DocumentSnapshot> {
  // A document id cannot contain a slash; anything else is simply not found.
  const org = accountId.includes("/") ? null : await db.doc(`orgs/${accountId}`).get();
  if (!org || !isAttributed(org)) throw new ApiError(404, "account_not_found");
  return org;
}

/**
 * "Email already exists": the address belongs to a member of any workspace, or
 * a workspace is already waiting for it behind a pending owner invite that has
 * not lapsed. Otherwise answers the lapsed pending owner invites for it, which
 * the new account closes.
 */
async function emailCheck(
  db: Firestore,
  email: string
): Promise<{ exists: true } | { exists: false; lapsed: DocumentSnapshot[] }> {
  const [members, invites] = await Promise.all([
    db.collectionGroup("members").where("email", "==", email).limit(1).get(),
    db.collectionGroup("invites").where("email", "==", email).where("status", "==", "pending").get(),
  ]);
  if (!members.empty) return { exists: true };
  const now = Date.now();
  const ownerInvites = invites.docs.filter((invite) => invite.get("owner") === true);
  if (ownerInvites.some((invite) => !hasLapsed(invite, now))) return { exists: true };
  // An invite already closed stays "pending" with a `lapsedAt`: closing it again would
  // move its workspace's `canceledAt` on every later reuse of the email.
  return { exists: false, lapsed: ownerInvites.filter((invite) => !invite.get("lapsedAt")) };
}

/**
 * Close a lapsed owner invite (it expires now, so it can no longer be
 * accepted) and report its workspace lapsed: `canceledAt` (what the feed
 * carries) and `lapsedAt`, with `updatedAt` bumped so the hub sees it. A
 * workspace whose owner did accept is left alone (its invite is not pending).
 */
function closeLapsedOwnerInvite(
  batch: WriteBatch,
  invite: DocumentSnapshot,
  org: DocumentSnapshot | undefined,
  now: Timestamp
): void {
  batch.update(invite.ref, { expiresAt: now, lapsedAt: now });
  // Only an attributed, still ownerless workspace has a feed row to close.
  if (org && isAttributed(org) && !org.get("partner.ownerAcceptedAt") && !org.get("partner.firstPaidAt")) {
    batch.update(org.ref, { "partner.canceledAt": now, "partner.lapsedAt": now, "partner.updatedAt": now });
  }
}

/**
 * Open a workspace for a partner's customer: free plan, no owner yet, the
 * attribution frozen on it, and an owner invite. The invite email goes out the
 * way every invite email does — the onInviteCreated trigger.
 */
export async function createAccount(req: CreateAccountRequest): Promise<ProductAccount> {
  if (!PAID_PLANS.includes(req.plan as PaidPlanId)) throw new ApiError(422, "unsupported_plan");
  const db = getFirestore();
  const check = await emailCheck(db, req.ownerEmail);
  if (check.exists) throw new ApiError(409, "email_exists");
  const now = Timestamp.now();
  const lapsedOrgRefs = check.lapsed.flatMap((invite) => (invite.ref.parent.parent ? [invite.ref.parent.parent] : []));
  const lapsedOrgs = new Map(
    (lapsedOrgRefs.length > 0 ? await db.getAll(...lapsedOrgRefs) : []).map((org) => [org.ref.path, org])
  );
  // A workspace that paid counts as accepted (decision 89): its invite never lapses,
  // so the email stays taken and that paying customer is never reported canceled.
  if ([...lapsedOrgs.values()].some((org) => org.get("partner.firstPaidAt"))) throw new ApiError(409, "email_exists");

  const inviteId = db.collection("orgs").doc().id;
  const orgRef = await createOrg(db, {
    name: req.businessName,
    owner: null,
    fields: {
      attribution: {
        source: req.source,
        partnerId: req.partnerId,
        managerId: req.managerId,
        partnerCode: null,
        campaign: null,
        attributedAt: FieldValue.serverTimestamp(),
      },
      partner: newPartnerBlock({
        plan: req.plan as PaidPlanId,
        ownerEmailHash: emailHash(req.ownerEmail),
        ownerInviteId: inviteId,
        accepted: false,
      }),
    },
    also: (batch, ref) => {
      // Lapsed owner invites for this email must not attach later.
      for (const invite of check.lapsed) closeLapsedOwnerInvite(batch, invite, lapsedOrgs.get(invite.ref.parent.parent?.path ?? ""), now);
      batch.set(ref.collection("invites").doc(inviteId), {
        email: req.ownerEmail,
        role: "admin",
        owner: true,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + OWNER_INVITE_TTL_MS),
        invitedBy: null,
        locale: OWNER_INVITE_LOCALE,
      });
    },
  });
  if (check.lapsed.length > 0) {
    logger.info("lapsed owner invites closed", { orgIds: check.lapsed.map((i) => i.ref.parent.parent?.id) });
  }
  logger.info("partner account created", { orgId: orgRef.id, source: req.source });
  return toProductAccount(await orgRef.get());
}

/** Send the owner invite again, with a fresh expiry. */
export async function resendOwnerInvite(accountId: string): Promise<void> {
  const db = getFirestore();
  const org = await attributedOrg(db, accountId);
  const inviteId = org.get("partner.ownerInviteId") as string | null;
  const inviteRef = inviteId ? org.ref.collection("invites").doc(inviteId) : null;
  const inviteSnap = await inviteRef?.get();
  const invite = inviteSnap?.data();
  // A link signup has no owner invite; an accepted or declined one is settled.
  if (!inviteRef || !inviteSnap || !inviteId || invite?.status !== "pending") {
    throw new ApiError(409, "no_pending_owner_invite");
  }
  // Nobody accepted within 14 days: the hold is over and a resend cannot renew it,
  // unless the workspace paid (decision 89: it counts as accepted and never lapses).
  if (!org.get("partner.firstPaidAt") && (inviteSnap.get("lapsedAt") || hasLapsed(inviteSnap, Date.now()))) throw new ApiError(409, "owner_invite_lapsed");

  await inviteRef.update({ expiresAt: Timestamp.fromMillis(Date.now() + OWNER_INVITE_TTL_MS) });
  const outcome = await sendInviteEmailFor(db, accountId, inviteId, invite, {
    resend: { by: OWNER_INVITE_SENDER, at: Date.now() },
  });
  if ("skipped" in outcome) {
    // An email for this invite went out within the cooldown: the owner has it.
    if (outcome.skipped === "cooldown") return;
    throw new ApiError(500, outcome.skipped === "daily_limit" ? "invite_email_limit" : "mail_unavailable");
  }
  if (!outcome.sent.ok && !isLocalMailSkip(outcome.sent)) throw new ApiError(500, "mail_unavailable");
}

/** Attributed accounts changed since the cursor: `updatedAt >= since`, ascending, one page. */
export async function listAccounts(since: Date): Promise<ProductAccount[]> {
  // Only attributed orgs have a `partner` block, so the range filter selects them.
  const snap = await getFirestore()
    .collection("orgs")
    .where("partner.updatedAt", ">=", Timestamp.fromDate(since))
    .orderBy("partner.updatedAt")
    .limit(FEED_PAGE)
    .get();
  return snap.docs.map(toProductAccount);
}

const iso = (value: unknown): string | null => (value instanceof Timestamp ? value.toDate().toISOString() : null);

/** An attributed org doc as the hub sees it. Ids, business name and billing only. */
function toProductAccount(org: DocumentSnapshot): ProductAccount {
  const partner = org.get("partner") as PartnerBlock;
  const attribution = org.get("attribution") as Record<string, unknown>;
  return ProductAccount.parse({
    product: PARTNER_PRODUCT_ID,
    accountId: org.id,
    businessName: org.get("name"),
    ownerEmailHash: partner.ownerEmailHash,
    plan: partner.plan ?? ENTRY_PAID_PLAN,
    interval: partner.interval,
    createdAt: iso(org.get("createdAt")),
    ownerAcceptedAt: iso(partner.ownerAcceptedAt),
    activatedAt: iso(partner.activatedAt),
    firstPaidAt: iso(partner.firstPaidAt),
    periodEnd: iso(partner.periodEnd),
    canceledAt: iso(partner.canceledAt),
    attribution: { ...attribution, attributedAt: iso(attribution.attributedAt) },
    updatedAt: iso(partner.updatedAt),
  });
}
