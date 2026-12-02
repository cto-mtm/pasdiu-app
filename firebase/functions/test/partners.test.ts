// The partner API (src/partners/) — accounts: opening a workspace for someone
// else, the owner invite and its acceptance, the accounts feed (cursor, link
// signups, activation), checkout gates and the absent manual rail.
//
// Requests go through the partner API's own express app (partnerGet /
// partnerPost in helpers.ts); the customer side goes through the public API
// with real tokens, exactly as the app would. The caller check has its own
// file (partners-auth.test.ts); payments have theirs (partners-payments.test.ts).
import { createHash } from "node:crypto";
import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from "vitest";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { ProductAccount } from "@pasdiu/shared";
import { sendInviteEmailFor } from "../src/helpers/inviteMail.js";
import { sendMail } from "../src/helpers/mail.js";
import { activationSignal } from "../src/partners/hooks.js";
import { PLAN_LIMITS } from "../src/plans.js";
import {
  clearFirestore,
  makeUserToken,
  get,
  getAnon,
  post,
  patch,
  partnerGet,
  partnerPost,
  partnerPostRaw,
  seedClient,
  seedInvite,
  seedMember,
  seedOrg,
  seedProject,
  seedUsage,
  stripeEnv,
} from "./helpers.js";

// Never call the real mailer from tests (docs/mtmcya-mailer.md → Testing).
vi.mock("../src/helpers/mail.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/helpers/mail.js")>()),
  sendMail: vi.fn(async () => ({ ok: true, mailId: "mail-1", duplicate: false })),
}));
const sendMailMock = vi.mocked(sendMail);

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** A valid `POST /partner/accounts` body (what the hub sends). */
function accountBody(over: Record<string, unknown> = {}) {
  return {
    plan: "studio",
    businessName: "Luz Films",
    ownerName: "Luz Marina",
    ownerEmail: "luz@luzfilms.test",
    whatsapp: "+58 412 0000000",
    partnerId: "partner-1",
    managerId: "manager-1",
    source: "rep",
    ...over,
  };
}

/** Open an account through the API and return it as the hub would receive it. */
async function openAccount(over: Record<string, unknown> = {}): Promise<ProductAccount> {
  const res = await partnerPost("/accounts", accountBody(over));
  expect(res.status).toBe(201);
  return ProductAccount.parse(res.body);
}

async function feed(since?: string): Promise<ProductAccount[]> {
  const res = await partnerGet(`/accounts${since ? `?since=${encodeURIComponent(since)}` : ""}`);
  expect(res.status).toBe(200);
  return (res.body.accounts as unknown[]).map((row) => ProductAccount.parse(row));
}

const db = () => getFirestore();

beforeEach(async () => {
  sendMailMock.mockClear();
  await clearFirestore();
});

// ── POST /partner/accounts ──────────────────────────────────────────────────

describe("POST /partner/accounts", () => {
  it("opens a free workspace with no owner, the attribution frozen on it, and an owner invite", async () => {
    const res = await partnerPost("/accounts", accountBody({ ownerEmail: "  Luz@LuzFilms.test " }));
    expect(res.status).toBe(201);
    const account = ProductAccount.parse(res.body);
    expect(account).toMatchObject({
      product: "pasdiu",
      businessName: "Luz Films",
      ownerEmailHash: sha256("luz@luzfilms.test"),
      plan: "studio", // the plan it was opened for — never "free"
      interval: null,
      ownerAcceptedAt: null,
      activatedAt: null,
      firstPaidAt: null,
      periodEnd: null,
      canceledAt: null,
      attribution: { source: "rep", partnerId: "partner-1", managerId: "manager-1", partnerCode: null, campaign: null },
    });
    expect(account.attribution.attributedAt).toBe(account.createdAt);
    // Ids, business name and billing only: the owner's email and name never come back.
    expect(JSON.stringify(res.body)).not.toMatch(/luzfilms\.test|Luz Marina|412/i);

    const org = await db().doc(`orgs/${account.accountId}`).get();
    expect(org.get("ownerUid")).toBeNull();
    expect(org.get("plan")).toBe("free"); // like any signup: no trial, no paid plan
    expect(org.get("seatLimit")).toBe(PLAN_LIMITS.free.seatLimit);
    expect(org.get("subscriptionStatus")).toBe("none");
    expect((await org.ref.collection("usage").doc("current").get()).get("seats")).toBe(0);
    expect((await org.ref.collection("members").get()).size).toBe(0);
    const types = await db().collection("deliverableTypes").where("orgId", "==", org.id).get();
    expect(types.size).toBe(3);

    const invites = await org.ref.collection("invites").get();
    expect(invites.size).toBe(1);
    expect(invites.docs[0].id).toBe(org.get("partner.ownerInviteId"));
    expect(invites.docs[0].data()).toMatchObject({
      email: "luz@luzfilms.test",
      role: "admin",
      owner: true,
      status: "pending",
      invitedBy: null,
      locale: "es",
    });
    expect((invites.docs[0].get("expiresAt") as Timestamp).toMillis()).toBeGreaterThan(Date.now());
  });

  it("accepts a null manager and every attribution source the hub sends", async () => {
    for (const [i, source] of ["rep", "house_lead", "admin"].entries()) {
      const account = await openAccount({ ownerEmail: `src-${i}@x.test`, managerId: null, source });
      expect(account.attribution).toMatchObject({ source, managerId: null });
    }
  });

  it("400s invalid on a malformed body", async () => {
    const bad = [
      {},
      accountBody({ ownerEmail: "not-an-email" }),
      accountBody({ businessName: "   " }),
      accountBody({ businessName: "a".repeat(61) }),
      accountBody({ partnerId: "" }),
      accountBody({ source: "friend" }),
      accountBody({ managerId: undefined }),
    ];
    for (const body of bad) {
      const res = await partnerPost("/accounts", body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "invalid_body", code: "invalid" });
    }
    expect((await db().collection("orgs").get()).size).toBe(0);
  });

  it("422s unsupported for a plan Pasdiu does not sell — the free tier included", async () => {
    for (const plan of ["free", "enterprise", "clinicaPlus"]) {
      const res = await partnerPost("/accounts", accountBody({ plan }));
      expect(res.status).toBe(422);
      expect(res.body).toEqual({ error: "unsupported_plan", code: "unsupported" });
    }
    expect((await db().collection("orgs").get()).size).toBe(0);
  });

  it("409s email_exists when the email belongs to a member of any workspace", async () => {
    await seedOrg("org-existing");
    await seedMember("org-existing", "u-pa-existing", "contractor", { email: "taken@x.test" });
    const res = await partnerPost("/accounts", accountBody({ ownerEmail: "Taken@x.test" }));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "email_exists", code: "email_exists" });
    expect((await db().collection("orgs").get()).size).toBe(1); // nothing was created
  });

  it("409s email_exists when a workspace already waits behind a pending owner invite (a retry)", async () => {
    await openAccount();
    const retry = await partnerPost("/accounts", accountBody({ partnerId: "partner-2" }));
    expect(retry.status).toBe(409);
    expect(retry.body.code).toBe("email_exists");
    expect((await db().collection("orgs").get()).size).toBe(1);
  });

  it("does not count an ordinary pending team invite as an existing account", async () => {
    await seedOrg("org-inviter");
    await seedInvite("org-inviter", "inv-team", { email: "luz@luzfilms.test", role: "contractor" });
    await openAccount();
  });
});

// ── An owner invite lapses (contract §3, decisions 72 and 89, register row F16) ──

describe("an owner invite nobody accepted in 14 days lapses", () => {
  const DAY = 24 * 60 * 60 * 1000;

  /** Age the account's owner invite as if it had been created `days` ago. */
  async function ageOwnerInvite(accountId: string, days: number) {
    const org = await db().doc(`orgs/${accountId}`).get();
    const inviteId = org.get("partner.ownerInviteId") as string;
    const ref = org.ref.collection("invites").doc(inviteId);
    await ref.update({ createdAt: Timestamp.fromMillis(Date.now() - days * DAY) });
    return { inviteId, ref };
  }

  it("still holds the email on day 13", async () => {
    const first = await openAccount();
    await ageOwnerInvite(first.accountId, 13);
    const retry = await partnerPost("/accounts", accountBody({ partnerId: "partner-2" }));
    expect(retry.status).toBe(409);
    expect(retry.body.code).toBe("email_exists");
  });

  it("frees the email: another partner opens an account, the old invite closes and the old workspace reports lapsed", async () => {
    const first = await openAccount({ ownerEmail: "lapse-owner@x.test" });
    const { inviteId, ref } = await ageOwnerInvite(first.accountId, 15);

    const second = await openAccount({ ownerEmail: "lapse-owner@x.test", partnerId: "partner-2", managerId: null });
    expect(second.accountId).not.toBe(first.accountId);
    expect(second.attribution.partnerId).toBe("partner-2");

    // The old invite can no longer be accepted.
    expect(((await ref.get()).get("expiresAt") as Timestamp).toMillis()).toBeLessThanOrEqual(Date.now());
    const token = await makeUserToken({ uid: "u-pa-late", email: "lapse-owner@x.test" });
    expect((await post(`/orgs/${first.accountId}/invites/${inviteId}/accept`, token)).status).toBe(404);
    expect((await db().doc(`orgs/${first.accountId}`).get()).get("ownerUid")).toBeNull();

    // The hub sees the old account move, canceled, and the new one untouched.
    const rows = await feed(first.updatedAt);
    const old = rows.find((r) => r.accountId === first.accountId)!;
    expect(old.canceledAt).not.toBeNull();
    expect(old.ownerAcceptedAt).toBeNull();
    expect(old.updatedAt > first.updatedAt).toBe(true);
    expect(old.attribution).toEqual(first.attribution); // never rewritten
    expect((await db().doc(`orgs/${first.accountId}`).get()).get("partner.lapsedAt")).toBeInstanceOf(Timestamp);
    expect(rows.find((r) => r.accountId === second.accountId)?.canceledAt).toBeNull();

    // The new invite holds the email again.
    expect((await partnerPost("/accounts", accountBody({ ownerEmail: "lapse-owner@x.test", partnerId: "partner-3" }))).status).toBe(409);
  });

  it("a third reuse of the email leaves the first lapsed workspace as it was", async () => {
    const first = await openAccount({ ownerEmail: "reuse-owner@x.test" });
    await ageOwnerInvite(first.accountId, 15);
    const second = await openAccount({ ownerEmail: "reuse-owner@x.test", partnerId: "partner-2", managerId: null });
    const closed = (await db().doc(`orgs/${first.accountId}`).get()).get("partner") as { canceledAt: Timestamp; updatedAt: Timestamp };
    await ageOwnerInvite(second.accountId, 15);
    await openAccount({ ownerEmail: "reuse-owner@x.test", partnerId: "partner-3", managerId: null });
    const again = (await db().doc(`orgs/${first.accountId}`).get()).get("partner") as { canceledAt: Timestamp; updatedAt: Timestamp };
    expect(again.canceledAt.toMillis()).toBe(closed.canceledAt.toMillis());
    expect(again.updatedAt.toMillis()).toBe(closed.updatedAt.toMillis());
    expect((await db().doc(`orgs/${second.accountId}`).get()).get("partner.canceledAt")).toBeInstanceOf(Timestamp);
  });

  it("a workspace that paid without its owner accepting never lapses: the email stays taken, a resend still works (decision 89)", async () => {
    const first = await openAccount({ ownerEmail: "paid-owner@x.test" });
    await db().doc(`orgs/${first.accountId}`).update({ "partner.firstPaidAt": Timestamp.now() });
    await ageOwnerInvite(first.accountId, 15);
    const retry = await partnerPost("/accounts", accountBody({ ownerEmail: "paid-owner@x.test", partnerId: "partner-2" }));
    expect(retry.status).toBe(409);
    expect(retry.body.code).toBe("email_exists");
    expect((await db().doc(`orgs/${first.accountId}`).get()).get("partner.canceledAt")).toBeNull();
    expect((await partnerPost(`/accounts/${first.accountId}/invite`)).status).toBe(204);
  });

  it("a resend renews the link's expiry but never the hold, and a lapsed invite cannot be resent", async () => {
    const first = await openAccount();
    await ageOwnerInvite(first.accountId, 13);
    expect((await partnerPost(`/accounts/${first.accountId}/invite`)).status).toBe(204);
    await ageOwnerInvite(first.accountId, 15); // createdAt is untouched by the resend
    const res = await partnerPost(`/accounts/${first.accountId}/invite`);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "owner_invite_lapsed", code: "conflict" });
    expect((await partnerPost("/accounts", accountBody({ partnerId: "partner-2" }))).status).toBe(201);
  });

  it("honours a late acceptance while no newer account exists for the email", async () => {
    const first = await openAccount({ ownerEmail: "late-owner@x.test" });
    const { inviteId } = await ageOwnerInvite(first.accountId, 15); // expiresAt still ahead after a resend
    await db().doc(`orgs/${first.accountId}/invites/${inviteId}`).update({ expiresAt: Timestamp.fromMillis(Date.now() + DAY) });
    const token = await makeUserToken({ uid: "u-pa-late-ok", email: "late-owner@x.test" });
    expect((await post(`/orgs/${first.accountId}/invites/${inviteId}/accept`, token)).status).toBe(200);
    const [row] = await feed();
    expect(row.ownerAcceptedAt).not.toBeNull();
    expect(row.canceledAt).toBeNull();
  });
});

// ── The owner invite: email, acceptance, resend ─────────────────────────────

describe("owner invite", () => {
  /** The owner invite of an account, as the onInviteCreated trigger would receive it. */
  async function ownerInvite(accountId: string) {
    const org = await db().doc(`orgs/${accountId}`).get();
    const inviteId = org.get("partner.ownerInviteId") as string;
    const snap = await org.ref.collection("invites").doc(inviteId).get();
    return { inviteId, data: snap.data() ?? {} };
  }

  it("emails the owner Pasdiu's own owner copy, in Spanish, with the invite link and no reply-to", async () => {
    const account = await openAccount();
    const { inviteId, data } = await ownerInvite(account.accountId);
    // The trigger does not run under vitest (docs/testing.md): call its core.
    const outcome = await sendInviteEmailFor(db(), account.accountId, inviteId, data);
    expect(outcome).toEqual({ sent: { ok: true, mailId: "mail-1", duplicate: false } });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mail = sendMailMock.mock.calls[0][0];
    expect(mail.to).toBe("luz@luzfilms.test");
    expect(mail.kind).toBe("invite");
    expect(mail.idempotencyKey).toBe(`invite-${account.accountId}-${inviteId}`);
    expect(mail.replyTo).toBeUndefined();
    expect(mail.subject).toBe("Tu espacio de trabajo de Pasdiu para Luz Films está listo");
    expect(mail.text).toContain(`/invite/${account.accountId}/${inviteId}`);
    expect(mail.text).toContain("propietario");
    expect(mail.text).not.toContain("Administrador"); // not "join as a role"
    // Counted against the partner API's shared sender cap.
    const day = new Date().toISOString().slice(0, 10);
    expect((await db().doc(`mailQuota/user-partner-api-${day}`).get()).get("count")).toBe(1);
  });

  it("the public preview and the authed invite both say it is an owner invite", async () => {
    const account = await openAccount();
    const { inviteId } = await ownerInvite(account.accountId);
    const preview = await getAnon(`/orgs/${account.accountId}/invites/${inviteId}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.body).toEqual({ orgName: "Luz Films", role: "admin", emailHint: "l•••@luzfilms.test", owner: true });

    const token = await makeUserToken({ uid: "u-pa-owner-get", email: "luz@luzfilms.test" });
    const info = await get(`/orgs/${account.accountId}/invites/${inviteId}`, token);
    expect(info.status).toBe(200);
    expect(info.body).toEqual({ orgName: "Luz Films", role: "admin", email: "luz@luzfilms.test", owner: true });
  });

  it("accepting makes the invitee the owner and admin, takes the first seat, and stamps ownerAcceptedAt", async () => {
    const account = await openAccount({ ownerEmail: "accepting-owner@x.test" });
    const { inviteId } = await ownerInvite(account.accountId);
    const token = await makeUserToken({ uid: "u-pa-owner", email: "accepting-owner@x.test", displayName: "Luz Marina" });

    const res = await post(`/orgs/${account.accountId}/invites/${inviteId}/accept`, token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ orgId: account.accountId });

    const org = await db().doc(`orgs/${account.accountId}`).get();
    expect(org.get("ownerUid")).toBe("u-pa-owner");
    const member = await org.ref.collection("members").doc("u-pa-owner").get();
    expect(member.data()).toMatchObject({ role: "admin", email: "accepting-owner@x.test", orgName: "Luz Films" });
    expect((await org.ref.collection("usage").doc("current").get()).get("seats")).toBe(1);
    expect((await org.ref.collection("invites").doc(inviteId).get()).get("status")).toBe("accepted");
    // The attribution did not move.
    expect(org.get("attribution.partnerId")).toBe("partner-1");

    const [reported] = await feed();
    expect(reported.ownerAcceptedAt).not.toBeNull();
    expect(reported.updatedAt > account.updatedAt).toBe(true);
    expect(reported.attribution).toEqual(account.attribution);

    // Now the owner has an account: the email exists.
    const again = await partnerPost("/accounts", accountBody({ ownerEmail: "accepting-owner@x.test" }));
    expect(again.status).toBe(409);
  });

  it("only the invited email can accept (404 for anyone else), and the workspace stays ownerless", async () => {
    const account = await openAccount();
    const { inviteId } = await ownerInvite(account.accountId);
    const stranger = await makeUserToken({ uid: "u-pa-stranger", email: "stranger@x.test" });
    const res = await post(`/orgs/${account.accountId}/invites/${inviteId}/accept`, stranger);
    expect(res.status).toBe(404);
    const org = await db().doc(`orgs/${account.accountId}`).get();
    expect(org.get("ownerUid")).toBeNull();
    expect(org.get("partner.ownerAcceptedAt")).toBeNull();
  });

  it("an `owner` flag on an invite to a workspace that HAS an owner never transfers it", async () => {
    await seedOrg("org-owned"); // ownerUid: owner-org-owned
    await seedUsage("org-owned");
    await seedInvite("org-owned", "inv-fake-owner", { email: "sneaky@x.test", role: "admin", owner: true });
    const token = await makeUserToken({ uid: "u-pa-sneaky", email: "sneaky@x.test" });
    const res = await post("/orgs/org-owned/invites/inv-fake-owner/accept", token);
    expect(res.status).toBe(200);
    expect((await db().doc("orgs/org-owned").get()).get("ownerUid")).toBe("owner-org-owned");
  });

  describe("POST /partner/accounts/:id/invite (resend)", () => {
    it("204s, sends the invite again as a new mail event, and renews the expiry", async () => {
      const account = await openAccount();
      const { inviteId } = await ownerInvite(account.accountId);
      const inviteRef = db().doc(`orgs/${account.accountId}/invites/${inviteId}`);
      await inviteRef.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) }); // lapsed

      const res = await partnerPost(`/accounts/${account.accountId}/invite`);
      expect(res.status).toBe(204);
      expect(res.body).toEqual({});
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const mail = sendMailMock.mock.calls[0][0];
      expect(mail.to).toBe("luz@luzfilms.test");
      expect(mail.idempotencyKey).toMatch(new RegExp(`^invite-${account.accountId}-${inviteId}-resend-\\d+$`));
      expect(((await inviteRef.get()).get("expiresAt") as Timestamp).toMillis()).toBeGreaterThan(Date.now());
    });

    it("204s without a second email inside the resend cooldown", async () => {
      const account = await openAccount();
      expect((await partnerPost(`/accounts/${account.accountId}/invite`)).status).toBe(204);
      expect((await partnerPost(`/accounts/${account.accountId}/invite`)).status).toBe(204);
      expect(sendMailMock).toHaveBeenCalledTimes(1);
    });

    it("500s internal when the mailer refuses, so the hub knows nothing went out", async () => {
      const account = await openAccount();
      sendMailMock.mockResolvedValueOnce({ ok: false, status: 429, error: "quota_exceeded" });
      const res = await partnerPost(`/accounts/${account.accountId}/invite`);
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: "mail_unavailable", code: "internal" });
    });

    it("404s not_found for an unknown account and for a workspace that is not attributed", async () => {
      await seedOrg("org-plain");
      for (const id of ["nope", "org-plain"]) {
        const res = await partnerPost(`/accounts/${id}/invite`);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "account_not_found", code: "not_found" });
      }
      expect(sendMailMock).not.toHaveBeenCalled();
    });

    it("409s conflict once the owner has accepted", async () => {
      const account = await openAccount({ ownerEmail: "resend-owner@x.test" });
      const { inviteId } = await ownerInvite(account.accountId);
      const token = await makeUserToken({ uid: "u-pa-owner-rs", email: "resend-owner@x.test" });
      await post(`/orgs/${account.accountId}/invites/${inviteId}/accept`, token);

      const res = await partnerPost(`/accounts/${account.accountId}/invite`);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "no_pending_owner_invite", code: "conflict" });
      expect(sendMailMock).not.toHaveBeenCalled();
    });
  });
});

// ── GET /partner/accounts ───────────────────────────────────────────────────

describe("GET /partner/accounts (the feed)", () => {
  it("reports a link signup (`?src=p-<code>`) as source link with the partner code, on the entry paid plan", async () => {
    const token = await makeUserToken({ uid: "u-pa-link", email: "Link.Owner@x.test" });
    const created = await post("/orgs", token, { name: "Link Studio", signupSource: "p-maria" });
    expect(created.status).toBe(201);

    const accounts = await feed();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      accountId: created.body.orgId,
      businessName: "Link Studio",
      ownerEmailHash: sha256("link.owner@x.test"),
      plan: "studio", // Pasdiu's entry paid plan; the org itself is on free
      interval: null,
      activatedAt: null,
      firstPaidAt: null,
      attribution: { source: "link", partnerId: null, managerId: null, partnerCode: "maria", campaign: null },
    });
    expect(accounts[0].ownerAcceptedAt).toBe(accounts[0].createdAt); // they signed up themselves
    // The marketing field is untouched.
    expect((await db().doc(`orgs/${created.body.orgId}`).get()).get("signupSource")).toBe("p-maria");
  });

  it("credits a link only on the user's first workspace (decision 88): a later one keeps the source, uncredited", async () => {
    const token = await makeUserToken({ uid: "u-pa-link-2nd", email: "second@x.test" });
    const first = await post("/orgs", token, { name: "First Studio", signupSource: "p-maria" });
    const second = await post("/orgs", token, { name: "Second Studio", signupSource: "p-pedro" });
    expect([first.status, second.status]).toEqual([201, 201]);
    const later = await db().doc(`orgs/${second.body.orgId}`).get();
    expect(later.get("signupSource")).toBe("p-pedro");
    expect(later.get("attribution")).toBeUndefined();
    expect(later.get("partner")).toBeUndefined();
    expect((await feed()).map((r) => r.accountId)).toEqual([first.body.orgId]);
  });

  it("never credits an existing user: a member of any workspace (a client reviewer too) gets no attribution", async () => {
    await seedOrg("org-agency");
    await seedMember("org-agency", "u-pa-existing-rev", "client", { email: "reviewer@x.test" });
    const token = await makeUserToken({ uid: "u-pa-existing-rev", email: "reviewer@x.test" });
    const created = await post("/orgs", token, { name: "My Own Studio", signupSource: "p-maria" });
    expect(created.status).toBe(201);
    const org = await db().doc(`orgs/${created.body.orgId}`).get();
    expect(org.get("signupSource")).toBe("p-maria");
    expect(org.get("attribution")).toBeUndefined();
    expect(await feed()).toEqual([]);
  });

  it("leaves out workspaces with no partner: a plain signup, a marketing source, a bare `p-`", async () => {
    const token = await makeUserToken({ uid: "u-pa-plain", email: "plain@x.test" });
    for (const body of [
      { name: "Plain Studio" },
      { name: "Ad Studio", signupSource: "instagram:bio" },
      { name: "Bare Studio", signupSource: "p-" },
      { name: "Lookalike Studio", signupSource: "pr-campaign" },
    ]) {
      const created = await post("/orgs", token, body);
      expect(created.status).toBe(201);
      const org = await db().doc(`orgs/${created.body.orgId}`).get();
      expect(org.get("attribution")).toBeUndefined();
      expect(org.get("partner")).toBeUndefined();
    }
    expect(await feed()).toEqual([]);
  });

  it("is ordered by updatedAt ascending, and `since` is inclusive", async () => {
    const first = await openAccount({ ownerEmail: "first@x.test", businessName: "First" });
    const second = await openAccount({ ownerEmail: "second@x.test", businessName: "Second" });
    const third = await openAccount({ ownerEmail: "third@x.test", businessName: "Third" });

    expect((await feed()).map((a) => a.businessName)).toEqual(["First", "Second", "Third"]);
    // Inclusive: asking from an account's own updatedAt returns it again.
    expect((await feed(second.updatedAt)).map((a) => a.businessName)).toEqual(["Second", "Third"]);
    const after = new Date(new Date(third.updatedAt).getTime() + 1).toISOString();
    expect(await feed(after)).toEqual([]);
    expect(first.updatedAt <= second.updatedAt && second.updatedAt <= third.updatedAt).toBe(true);
  });

  it("a change moves an account to the end of the feed: renaming bumps updatedAt", async () => {
    const renamedLater = await openAccount({ ownerEmail: "renamer@x.test", businessName: "Before" });
    await openAccount({ ownerEmail: "other@x.test", businessName: "Other" });
    const org = await db().doc(`orgs/${renamedLater.accountId}`).get();
    const token = await makeUserToken({ uid: "u-pa-renamer", email: "renamer@x.test" });
    await post(`/orgs/${org.id}/invites/${org.get("partner.ownerInviteId")}/accept`, token);
    const cursor = (await feed()).at(-1)!.updatedAt;

    const res = await patch(`/orgs/${org.id}`, token, { name: "After" });
    expect(res.status).toBe(200);

    const changed = await feed(cursor);
    expect(changed.at(-1)).toMatchObject({ accountId: org.id, businessName: "After" });
    expect(changed.at(-1)!.updatedAt > cursor).toBe(true);
  });

  it("400s invalid on a `since` that is not a date", async () => {
    const res = await partnerGet("/accounts?since=yesterday");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_since", code: "invalid" });
  });
});

// ── Activation ──────────────────────────────────────────────────────────────

describe("activation moment (a client, a project and an invite to someone else)", () => {
  it("stamps activatedAt once all three exist — and only once", async () => {
    const account = await openAccount();
    const id = account.accountId;

    await seedClient(id, "c-act");
    await activationSignal(id);
    await seedProject(id, "p-act");
    await activationSignal(id);
    // A client and a project, but the only invite is the owner's own.
    expect((await feed())[0].activatedAt).toBeNull();

    await seedInvite(id, "inv-act", { email: "editor@x.test" });
    await activationSignal(id);
    const activated = (await feed())[0];
    expect(activated.activatedAt).not.toBeNull();
    expect(activated.updatedAt > account.updatedAt).toBe(true);

    await activationSignal(id);
    expect((await feed())[0]).toEqual(activated); // not re-stamped, not re-bumped
  });

  it("does nothing for a workspace with no attribution", async () => {
    await seedOrg("org-act-plain");
    await seedClient("org-act-plain", "c-plain");
    await seedProject("org-act-plain", "p-plain");
    await seedInvite("org-act-plain", "inv-plain");
    await activationSignal("org-act-plain");
    await activationSignal("org-missing");
    expect((await db().doc("orgs/org-act-plain").get()).get("partner")).toBeUndefined();
    expect((await db().doc("orgs/org-missing").get()).exists).toBe(false);
  });
});

// ── POST /partner/accounts/:id/checkout ─────────────────────────────────────
// Offline legs only, as for POST /billing/checkout (docs/testing.md): the
// session itself is a Stripe network call.

describe("POST /partner/accounts/:id/checkout", () => {
  const body = { plan: "studio", interval: "month" };

  it("400s invalid without a plan and interval", async () => {
    const account = await openAccount();
    for (const bad of [{}, { plan: "studio" }, { interval: "month" }]) {
      const res = await partnerPost(`/accounts/${account.accountId}/checkout`, bad);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("invalid");
    }
  });

  it("422s unsupported for a plan or interval Pasdiu does not sell", async () => {
    const account = await openAccount();
    for (const bad of [
      { plan: "free", interval: "month" },
      { plan: "enterprise", interval: "year" },
      { plan: "studio", interval: "event" },
      { plan: "agency", interval: "week" },
    ]) {
      const res = await partnerPost(`/accounts/${account.accountId}/checkout`, bad);
      expect(res.status).toBe(422);
      expect(res.body).toEqual({ error: "unsupported_plan_or_interval", code: "unsupported" });
    }
  });

  it("404s not_found for an unknown account and for a workspace that is not attributed", async () => {
    await seedOrg("org-co-plain");
    for (const id of ["nope", "org-co-plain"]) {
      const res = await partnerPost(`/accounts/${id}/checkout`, body);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("not_found");
    }
  });

  describe("with billing disabled (no Stripe env)", () => {
    let restore: () => void;
    beforeAll(() => {
      restore = stripeEnv({});
    });
    afterAll(() => restore());

    it("503s not_configured", async () => {
      const account = await openAccount();
      const res = await partnerPost(`/accounts/${account.accountId}/checkout`, body);
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "billing_disabled", code: "not_configured" });
    });
  });
});

// ── The manual rail and the envelope ────────────────────────────────────────

describe("manual rail (Pasdiu has none)", () => {
  it("422s unsupported on report, confirm and reject", async () => {
    const report = {
      accountId: "any", plan: "studio", interval: "month", amountCents: 4900,
      method: "zelle", reference: "ref-1", receiptPath: "receipts/x.jpg", reportedBy: "partner-1",
    };
    for (const [path, payload] of [
      ["/payments", report],
      ["/payments/pay-1/confirm", undefined],
      ["/payments/pay-1/reject", undefined],
    ] as const) {
      const res = await partnerPost(path, payload);
      expect(res.status).toBe(422);
      expect(res.body).toEqual({ error: "manual_rail_unsupported", code: "unsupported" });
    }
    expect((await db().collection("payments").get()).size).toBe(0);
  });
});

describe("error envelope", () => {
  it("answers an unknown route with 404 { error, code: not_found }", async () => {
    for (const res of [await partnerGet("/nope"), await partnerPost("/accounts/x/unknown")]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "route_not_found", code: "not_found" });
    }
  });

  it("answers a body that is not JSON with 400 invalid", async () => {
    const res = await partnerPostRaw("/accounts", "{not json");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_body", code: "invalid" });
  });
});
