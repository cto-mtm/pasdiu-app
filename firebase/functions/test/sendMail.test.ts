// sendMail (helpers/mail.ts) — the mtmcya-mailer client. google-auth-library
// is mocked, so no token is minted and the real mailer is never called
// (docs/mtmcya-mailer.md → Testing); these pin the status handling from the
// doc's API reference: 202/200 success, suppressed, one retry on 5xx/network,
// no retry on 4xx, and "never throws".
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { sendMail, type SendMailInput } from "../src/helpers/mail.js";

const { request, getIdTokenClient } = vi.hoisted(() => {
  const request = vi.fn();
  return { request, getIdTokenClient: vi.fn(async (_audience: string) => ({ request })) };
});
vi.mock("google-auth-library", () => ({
  GoogleAuth: vi.fn(function GoogleAuth() {
    return { getIdTokenClient };
  }),
}));

const ENDPOINT = "https://mailer.test/sendEndpoint";
const INPUT: SendMailInput = {
  to: "success@simulator.amazonses.com",
  subject: "Hi",
  text: "Hello",
  kind: "invite",
  idempotencyKey: "invite-org-a-inv-1",
};

const reply = (status: number, data: unknown) => ({ status, data });

beforeEach(() => {
  request.mockReset();
  getIdTokenClient.mockClear();
  process.env.MAILER_URL = ENDPOINT;
  delete process.env.FUNCTIONS_EMULATOR;
});

afterEach(() => {
  delete process.env.MAILER_URL;
});

describe("sendMail", () => {
  it("skips without a network call when MAILER_URL is unset", async () => {
    delete process.env.MAILER_URL;
    expect(await sendMail(INPUT)).toEqual({ ok: false, status: 0, error: "mailer_not_configured" });
    expect(getIdTokenClient).not.toHaveBeenCalled();
  });

  it("skips in the functions emulator even with MAILER_URL set (functions/.env)", async () => {
    process.env.FUNCTIONS_EMULATOR = "true";
    try {
      expect(await sendMail(INPUT)).toEqual({ ok: false, status: 0, error: "mailer_not_configured" });
      expect(getIdTokenClient).not.toHaveBeenCalled();
    } finally {
      delete process.env.FUNCTIONS_EMULATOR;
    }
  });

  it("POSTs the input with an ID token for the mailer audience (202 → queued)", async () => {
    request.mockResolvedValueOnce(reply(202, { mailId: "m-1" }));
    expect(await sendMail(INPUT)).toEqual({ ok: true, mailId: "m-1", duplicate: false });
    expect(getIdTokenClient).toHaveBeenCalledWith(ENDPOINT);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: ENDPOINT, method: "POST", data: INPUT }));
  });

  it("treats 200 duplicate as success", async () => {
    request.mockResolvedValueOnce(reply(200, { mailId: "m-1", duplicate: true }));
    expect(await sendMail(INPUT)).toEqual({ ok: true, mailId: "m-1", duplicate: true });
  });

  it("treats 200 suppressed as success", async () => {
    request.mockResolvedValueOnce(reply(200, { suppressed: true }));
    expect(await sendMail(INPUT)).toEqual({ ok: true, suppressed: true });
  });

  it("returns 4xx errors without retrying", async () => {
    request.mockResolvedValueOnce(reply(409, { error: "idempotency_key_reuse", mailId: "m-0" }));
    expect(await sendMail(INPUT)).toEqual({ ok: false, status: 409, error: "idempotency_key_reuse" });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("maps Cloud Run's HTML 403 (not onboarded) to http_403", async () => {
    request.mockResolvedValueOnce(reply(403, "<html>Forbidden</html>"));
    expect(await sendMail(INPUT)).toEqual({ ok: false, status: 403, error: "http_403" });
  });

  it("retries once on 5xx", async () => {
    request
      .mockResolvedValueOnce(reply(500, { error: "internal" }))
      .mockResolvedValueOnce(reply(202, { mailId: "m-2" }));
    expect(await sendMail(INPUT)).toEqual({ ok: true, mailId: "m-2", duplicate: false });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("gives up after a second 5xx", async () => {
    request.mockResolvedValue(reply(503, { error: "internal" }));
    expect(await sendMail(INPUT)).toEqual({ ok: false, status: 503, error: "internal" });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("never throws on network errors (one retry, then network_error)", async () => {
    request.mockRejectedValue(new Error("ECONNRESET"));
    expect(await sendMail(INPUT)).toEqual({ ok: false, status: 0, error: "network_error" });
    expect(request).toHaveBeenCalledTimes(2);
  });
});
