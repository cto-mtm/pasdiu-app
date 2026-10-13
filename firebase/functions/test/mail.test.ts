// Invite emails — sendInviteEmailFor (the onInviteCreated trigger's core)
// called directly against the emulator, same pattern as reconcileOrg: the
// deployed Firestore trigger isn't running under vitest, so the thin wrapper
// in src/index.ts stays untested here and the plain function carries the
// logic (docs/testing.md). The mailer itself is never called from tests
// (docs/mtmcya-mailer.md → Testing): sendMail is mocked and the assertions
// target its input — recipient, kind, idempotencyKey, replyTo, rendered copy.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { getFirestore } from "firebase-admin/firestore";
import { sendInviteEmailFor } from "../src/helpers/inviteMail.js";
import { sendMail, type SendMailInput } from "../src/helpers/mail.js";
import {
  ORG_DAILY_INVITE_EMAILS,
  USER_DAILY_INVITE_EMAILS,
  INVITE_RESEND_COOLDOWN_MS,
} from "../src/helpers/mailLimits.js";
import { clearFirestore, seedOrg, seedInvite } from "./helpers.js";

vi.mock("../src/helpers/mail.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/helpers/mail.js")>()),
  sendMail: vi.fn(async () => ({ ok: true, mailId: "mail-1", duplicate: false })),
}));
const sendMailMock = vi.mocked(sendMail);

const ORG = "org-a";
// appUrl() (helpers/stripe.ts) reads APP_URL lazily on every call — drop any
// value inherited from the shell so the expected origin is the default.
delete process.env.APP_URL;
const INVITE_URL = (inviteId: string) => `http://localhost:5173/invite/${ORG}/${inviteId}`;

/** The invite doc as the trigger would receive it (event.data.data()). */
async function inviteData(inviteId: string): Promise<Record<string, unknown>> {
  const snap = await getFirestore().doc(`orgs/${ORG}/invites/${inviteId}`).get();
  return snap.data() ?? {};
}

async function runFor(inviteId: string, resend?: { by: string; at: number }) {
  return sendInviteEmailFor(getFirestore(), ORG, inviteId, await inviteData(inviteId), { resend });
}

/** The input of the only (or last) sendMail call. */
function sent(): SendMailInput {
  const { calls } = sendMailMock.mock;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][0];
}

beforeEach(async () => {
  sendMailMock.mockClear();
  await clearFirestore();
  await seedOrg(ORG); // org name: "Org org-a"
});

describe("sendInviteEmailFor (onInviteCreated's core)", () => {
  it("sends one personal invite email for a pending invite", async () => {
    await seedInvite(ORG, "inv-mail-en", { email: "mail-en@test.dev", role: "pm" });
    const outcome = await runFor("inv-mail-en");
    expect(outcome).toEqual({ sent: { ok: true, mailId: "mail-1", duplicate: false } });
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    const mail = sent();
    expect(mail.to).toBe("mail-en@test.dev");
    expect(mail.kind).toBe("invite");
    expect(mail.idempotencyKey).toBe(`invite-${ORG}-inv-mail-en`);
    // Invites are mail a person must receive — never unsubscribable.
    expect(mail.unsubscribeTopic).toBeUndefined();
    // Subject names the org (read from the org doc — the invite carries no orgName).
    expect(mail.subject).toBe(`You're invited to Org ${ORG} on Pasdiu`);
    // HTML: invite link, localized copy, localized role name; plain-URL fallback too.
    expect(mail.html).toContain(INVITE_URL("inv-mail-en"));
    expect(mail.html).toContain("You've been invited to join");
    expect(mail.html).toContain("Project Manager");
    // Text alternative carries the same link.
    expect(mail.text).toContain(INVITE_URL("inv-mail-en"));
  });

  it("routes replies to the inviting manager's email", async () => {
    await getFirestore().doc("users/u-inviter").set({ displayName: "Paula", email: "paula@test.dev" });
    await seedInvite(ORG, "inv-mail-reply", { email: "mail-reply@test.dev", invitedBy: "u-inviter" });
    await runFor("inv-mail-reply");
    expect(sent().replyTo).toBe("paula@test.dev");
  });

  it("omits replyTo when the inviter has no identity doc", async () => {
    await seedInvite(ORG, "inv-mail-noreply", { email: "mail-noreply@test.dev", invitedBy: "u-departed" });
    await runFor("inv-mail-noreply");
    expect(sent().replyTo).toBeUndefined();
  });

  it("renders Spanish when the invite carries locale: 'es'", async () => {
    await seedInvite(ORG, "inv-mail-es", { email: "mail-es@test.dev", role: "pm", locale: "es" });
    await runFor("inv-mail-es");

    const mail = sent();
    expect(mail.subject).toBe(`Te han invitado a Org ${ORG} en Pasdiu`);
    expect(mail.html).toContain("Gestor de proyecto"); // es role name
    expect(mail.html).toContain(INVITE_URL("inv-mail-es"));
  });

  it("falls back to English when the invite has no locale", async () => {
    // seedInvite's default shape has no locale (pre-locale invites still work).
    await seedInvite(ORG, "inv-mail-noloc", { email: "mail-noloc@test.dev" });
    await runFor("inv-mail-noloc");
    expect(sent().subject).toBe(`You're invited to Org ${ORG} on Pasdiu`);
  });

  it("prefers the invite's denormalized orgName over the org doc", async () => {
    await seedInvite(ORG, "inv-mail-denorm", { email: "mail-denorm@test.dev", orgName: "Denorm Studio" });
    await runFor("inv-mail-denorm");
    expect(sent().subject).toBe("You're invited to Denorm Studio on Pasdiu");
  });

  it("skips a revoked invite (no send)", async () => {
    await seedInvite(ORG, "inv-mail-rev", { email: "mail-rev@test.dev", status: "revoked" });
    expect(await runFor("inv-mail-rev")).toEqual({ skipped: "not_pending" });
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("skips an accepted invite (no send)", async () => {
    await seedInvite(ORG, "inv-mail-acc", { email: "mail-acc@test.dev", status: "accepted" });
    expect(await runFor("inv-mail-acc")).toEqual({ skipped: "not_pending" });
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("is idempotent: a retriggered invite reuses the same key with the same content", async () => {
    await seedInvite(ORG, "inv-mail-twice", { email: "mail-twice@test.dev" });
    await runFor("inv-mail-twice");
    await runFor("inv-mail-twice");

    const [first, second] = sendMailMock.mock.calls.map((c) => c[0]);
    // Same key + identical content → the mailer dedupes (200 duplicate, not a 409).
    expect(second).toEqual(first);
  });

  it("a resend is a new event with its own idempotency key", async () => {
    await seedInvite(ORG, "inv-mail-rs", { email: "mail-rs@test.dev" });
    await runFor("inv-mail-rs", { by: "u-mgr", at: 1_700_000_000_000 });
    expect(sent().idempotencyKey).toBe(`invite-${ORG}-inv-mail-rs-resend-1700000000000`);
    expect(sent().idempotencyKey!.length).toBeLessThanOrEqual(128);
  });

  it("passes a mailer failure through without throwing", async () => {
    sendMailMock.mockResolvedValueOnce({ ok: false, status: 429, error: "quota_exceeded" });
    await seedInvite(ORG, "inv-mail-quota", { email: "mail-quota@test.dev" });
    expect(await runFor("inv-mail-quota")).toEqual({ sent: { ok: false, status: 429, error: "quota_exceeded" } });
  });

  it("skips (no send) in deployed prod when APP_URL is unset", async () => {
    // K_SERVICE marks deployed Cloud Run/Functions; without APP_URL the link
    // would be the dev fallback http://localhost:5173 — a dead link for real
    // recipients, so the send is skipped with an error log instead.
    await seedInvite(ORG, "inv-mail-noapp", { email: "mail-noapp@test.dev" });
    process.env.K_SERVICE = "api";
    try {
      expect(await runFor("inv-mail-noapp")).toEqual({ skipped: "no_app_url" });
      expect(sendMailMock).not.toHaveBeenCalled();

      // With APP_URL configured the same invite sends.
      process.env.APP_URL = "https://app.example.com";
      await runFor("inv-mail-noapp");
      expect(sent().html).toContain(`https://app.example.com/invite/${ORG}/inv-mail-noapp`);
    } finally {
      delete process.env.K_SERVICE;
      delete process.env.APP_URL;
    }
  });
});

describe("invite-email limits (helpers/mailLimits.ts)", () => {
  const NOW = Date.UTC(2026, 9, 1, 12); // 2026-10-01T12:00Z
  const DAY = "2026-10-01";
  const quota = (id: string) => getFirestore().doc(`mailQuota/${id}`).get();

  it("counts each email against the org and the sender, and stamps the invite", async () => {
    await seedInvite(ORG, "inv-lim-count", { email: "lim-count@test.dev", invitedBy: "u-inviter" });
    await runFor("inv-lim-count", { by: "u-mgr", at: NOW });

    expect((await quota(`org-${ORG}-${DAY}`)).get("count")).toBe(1);
    // A resend counts against the RESENDING manager, not the original inviter.
    expect((await quota(`user-u-mgr-${DAY}`)).get("count")).toBe(1);
    expect((await quota(`user-u-inviter-${DAY}`)).exists).toBe(false);
    expect((await quota(`org-${ORG}-${DAY}`)).get("expireAt")).toBeTruthy(); // TTL field

    const invite = await getFirestore().doc(`orgs/${ORG}/invites/inv-lim-count`).get();
    expect(invite.get("lastEmailedAt").toMillis()).toBe(NOW);
  });

  it("the creation email counts against invitedBy", async () => {
    await seedInvite(ORG, "inv-lim-create", { email: "lim-create@test.dev", invitedBy: "u-inviter" });
    await runFor("inv-lim-create");
    const today = new Date().toISOString().slice(0, 10);
    expect((await quota(`user-u-inviter-${today}`)).get("count")).toBe(1);
  });

  it("skips once the org's daily cap is reached", async () => {
    await getFirestore().doc(`mailQuota/org-${ORG}-${DAY}`).set({ count: ORG_DAILY_INVITE_EMAILS });
    await seedInvite(ORG, "inv-lim-org", { email: "lim-org@test.dev" });
    expect(await runFor("inv-lim-org", { by: "u-mgr", at: NOW })).toEqual({ skipped: "daily_limit" });
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("a capped creation email flags the invite; a later successful resend clears it", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await getFirestore().doc(`mailQuota/org-${ORG}-${today}`).set({ count: ORG_DAILY_INVITE_EMAILS });
    await seedInvite(ORG, "inv-lim-flag", { email: "lim-flag@test.dev" });
    const inviteRef = getFirestore().doc(`orgs/${ORG}/invites/inv-lim-flag`);

    expect(await runFor("inv-lim-flag")).toEqual({ skipped: "daily_limit" });
    expect((await inviteRef.get()).get("emailSkipped")).toBe("daily_limit");

    // Next day, the manager resends: it goes out and the flag disappears.
    const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
    expect(await runFor("inv-lim-flag", { by: "u-mgr", at: tomorrow })).toHaveProperty("sent");
    expect((await inviteRef.get()).get("emailSkipped")).toBeUndefined();
  });

  it("a capped resend does not flag the invite (the 429 tells the manager)", async () => {
    await getFirestore().doc(`mailQuota/org-${ORG}-${DAY}`).set({ count: ORG_DAILY_INVITE_EMAILS });
    await seedInvite(ORG, "inv-lim-noflag", { email: "lim-noflag@test.dev" });
    await runFor("inv-lim-noflag", { by: "u-mgr", at: NOW });
    const invite = await getFirestore().doc(`orgs/${ORG}/invites/inv-lim-noflag`).get();
    expect(invite.get("emailSkipped")).toBeUndefined();
  });

  it("skips once the sender's daily cap is reached (across workspaces)", async () => {
    await getFirestore().doc(`mailQuota/user-u-mgr-${DAY}`).set({ count: USER_DAILY_INVITE_EMAILS });
    await seedInvite(ORG, "inv-lim-user", { email: "lim-user@test.dev" });
    expect(await runFor("inv-lim-user", { by: "u-mgr", at: NOW })).toEqual({ skipped: "daily_limit" });
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("caps reset on the next UTC day", async () => {
    await getFirestore().doc(`mailQuota/org-${ORG}-${DAY}`).set({ count: ORG_DAILY_INVITE_EMAILS });
    await seedInvite(ORG, "inv-lim-tomorrow", { email: "lim-tomorrow@test.dev" });
    const tomorrow = NOW + 24 * 60 * 60 * 1000;
    expect(await runFor("inv-lim-tomorrow", { by: "u-mgr", at: tomorrow })).toHaveProperty("sent");
  });

  it("refuses a resend within the cooldown of the last email, allows it after", async () => {
    await seedInvite(ORG, "inv-lim-cool", { email: "lim-cool@test.dev" });
    await runFor("inv-lim-cool", { by: "u-mgr", at: NOW });

    const soon = NOW + INVITE_RESEND_COOLDOWN_MS - 1;
    expect(await runFor("inv-lim-cool", { by: "u-mgr", at: soon })).toEqual({ skipped: "cooldown" });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    // A refused resend uses no quota.
    expect((await quota(`org-${ORG}-${DAY}`)).get("count")).toBe(1);

    const later = NOW + INVITE_RESEND_COOLDOWN_MS;
    expect(await runFor("inv-lim-cool", { by: "u-mgr", at: later })).toHaveProperty("sent");
    expect(sendMailMock).toHaveBeenCalledTimes(2);
  });

  it("a failed send lifts the cooldown stamp and flags the invite", async () => {
    await seedInvite(ORG, "inv-lim-fail", { email: "lim-fail@test.dev" });
    const inviteRef = getFirestore().doc(`orgs/${ORG}/invites/inv-lim-fail`);

    // First resend goes out → stamped at NOW.
    await runFor("inv-lim-fail", { by: "u-mgr", at: NOW });
    const later = NOW + INVITE_RESEND_COOLDOWN_MS;

    // Next resend fails at the mailer → stamp restored to NOW, row flagged.
    sendMailMock.mockResolvedValueOnce({ ok: false, status: 503, error: "internal" });
    expect(await runFor("inv-lim-fail", { by: "u-mgr", at: later })).toHaveProperty("sent.ok", false);
    let invite = await inviteRef.get();
    expect(invite.get("lastEmailedAt").toMillis()).toBe(NOW);
    expect(invite.get("emailSkipped")).toBe("send_failed");

    // An immediate retry is NOT blocked by the cooldown (nothing went out)…
    expect(await runFor("inv-lim-fail", { by: "u-mgr", at: later + 1 })).toEqual({
      sent: { ok: true, mailId: "mail-1", duplicate: false },
    });
    // …and its success clears the flag.
    invite = await inviteRef.get();
    expect(invite.get("emailSkipped")).toBeUndefined();
    expect(invite.get("lastEmailedAt").toMillis()).toBe(later + 1);
    // The failed attempt still spent its counter slot (errs toward less mail).
    expect((await quota(`org-${ORG}-${DAY}`)).get("count")).toBe(3);
  });

  it("a failed first email removes the stamp entirely and flags the invite", async () => {
    sendMailMock.mockResolvedValueOnce({ ok: false, status: 0, error: "network_error" });
    await seedInvite(ORG, "inv-lim-fail1", { email: "lim-fail1@test.dev" });
    await runFor("inv-lim-fail1");
    const invite = await getFirestore().doc(`orgs/${ORG}/invites/inv-lim-fail1`).get();
    expect(invite.get("lastEmailedAt")).toBeUndefined();
    expect(invite.get("emailSkipped")).toBe("send_failed");
  });

  it("an unconfigured mailer locally is a no-op, not a failure (no flag)", async () => {
    sendMailMock.mockResolvedValueOnce({ ok: false, status: 0, error: "mailer_not_configured" });
    await seedInvite(ORG, "inv-lim-dev", { email: "lim-dev@test.dev" });
    await runFor("inv-lim-dev");
    const invite = await getFirestore().doc(`orgs/${ORG}/invites/inv-lim-dev`).get();
    expect(invite.get("emailSkipped")).toBeUndefined();
  });

  it("the original creation email starts the resend cooldown", async () => {
    await seedInvite(ORG, "inv-lim-fresh", { email: "lim-fresh@test.dev" });
    await runFor("inv-lim-fresh"); // the trigger's send, stamped with the real clock
    expect(await runFor("inv-lim-fresh", { by: "u-mgr", at: Date.now() })).toEqual({ skipped: "cooldown" });
  });
});
