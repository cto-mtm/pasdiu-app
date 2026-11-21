// The partner API's caller check (src/partners/auth.ts) — the deny paths.
//
// Everywhere else in the suite the check is skipped (emulator: no IAM, no
// Google). Here it is forced ON and the token verifier is a fake, so 401 / 403
// / 503 are tested without minting a real Google ID token. What the fake
// stands in for — signature, expiry and audience verification — is
// google-auth-library's job; everything this module decides is exercised.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createPartnerApp } from "../src/partners/routes.js";
import type { CallerClaims, TokenVerifier } from "../src/partners/auth.js";
import { clearFirestore, partnerGet } from "./helpers.js";

const AUDIENCE = "https://us-east5-demo-app.cloudfunctions.net/partnerApi";
const HUB = "hub-runtime@demo-hub.iam.gserviceaccount.com";

const CLAIMS: CallerClaims = { iss: "https://accounts.google.com", email: HUB, email_verified: true };

/** A verifier that accepts exactly the token "good" and records what it was asked to check. */
function fakeVerifier(claims: CallerClaims | undefined = CLAIMS) {
  const seen: { idToken: string; audience: string[] }[] = [];
  const verify: TokenVerifier = async (idToken, audience) => {
    seen.push({ idToken, audience });
    if (idToken !== "good") throw new Error("bad signature");
    return claims;
  };
  return { verify, seen };
}

const enforced = (verify: TokenVerifier) => createPartnerApp({ enforceAuth: true, verifyToken: verify });
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const ENV_KEYS = ["PARTNER_API_AUDIENCE", "PARTNER_API_CALLERS", "K_SERVICE"] as const;
let saved: Record<string, string | undefined>;

beforeEach(async () => {
  await clearFirestore();
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.PARTNER_API_AUDIENCE = AUDIENCE;
  process.env.PARTNER_API_CALLERS = HUB;
  delete process.env.K_SERVICE;
});
afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe("partner API caller check", () => {
  it("lets an allow-listed caller through, verifying against the configured audience", async () => {
    const { verify, seen } = fakeVerifier();
    const res = await request(enforced(verify)).get("/partner/accounts").set(bearer("good"));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accounts: [] });
    expect(seen).toEqual([{ idToken: "good", audience: [AUDIENCE] }]);
  });

  it("accepts several audiences and callers (comma-separated), case-insensitive on the email", async () => {
    process.env.PARTNER_API_AUDIENCE = `${AUDIENCE}, https://partnerapi-abc-ul.a.run.app`;
    process.env.PARTNER_API_CALLERS = `other@x.iam.gserviceaccount.com, ${HUB.toUpperCase()}`;
    const { verify, seen } = fakeVerifier();
    const res = await request(enforced(verify)).get("/partner/accounts").set(bearer("good"));
    expect(res.status).toBe(200);
    expect(seen[0].audience).toEqual([AUDIENCE, "https://partnerapi-abc-ul.a.run.app"]);
  });

  it("401s without a bearer token, never reaching the verifier", async () => {
    const { verify, seen } = fakeVerifier();
    const app = enforced(verify);
    for (const headers of [{}, { Authorization: "good" }, { Authorization: "Basic good" }]) {
      const res = await request(app).get("/partner/accounts").set(headers);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "missing_bearer_token", code: "unauthenticated" });
    }
    expect(seen).toEqual([]);
  });

  it("401s a token that fails verification", async () => {
    const res = await request(enforced(fakeVerifier().verify)).get("/partner/accounts").set(bearer("forged"));
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "invalid_token", code: "unauthenticated" });
  });

  it("401s a verified token with the wrong issuer, an unverified email, or no email", async () => {
    const bad: (CallerClaims | undefined)[] = [
      undefined,
      { ...CLAIMS, iss: "https://evil.example" },
      { ...CLAIMS, email_verified: false },
      { iss: CLAIMS.iss, email_verified: true },
    ];
    for (const claims of bad) {
      // `undefined` would pick the default parameter — pass the verifier explicitly.
      const verify: TokenVerifier = async () => claims;
      const res = await request(enforced(verify)).get("/partner/accounts").set(bearer("good"));
      expect(res.status).toBe(401);
      expect(res.body.code).toBe("unauthenticated");
    }
  });

  it("403s a valid Google caller that is not on the allow-list", async () => {
    const { verify } = fakeVerifier({ ...CLAIMS, email: "someone-else@demo-hub.iam.gserviceaccount.com" });
    const res = await request(enforced(verify)).get("/partner/accounts").set(bearer("good"));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "caller_not_allowed", code: "forbidden" });
  });

  it("503s not_configured when either variable is unset — even with a good token", async () => {
    const { verify, seen } = fakeVerifier();
    const app = enforced(verify);
    for (const missing of ["PARTNER_API_AUDIENCE", "PARTNER_API_CALLERS"] as const) {
      process.env.PARTNER_API_AUDIENCE = AUDIENCE;
      process.env.PARTNER_API_CALLERS = HUB;
      process.env[missing] = missing === "PARTNER_API_AUDIENCE" ? "" : " , ";
      const res = await request(app).get("/partner/accounts").set(bearer("good"));
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "partner_api_not_configured", code: "not_configured" });
    }
    expect(seen).toEqual([]); // fails closed before looking at the token
  });

  it("guards every route, before any body is read", async () => {
    const app = enforced(fakeVerifier().verify);
    const calls: ["get" | "post", string][] = [
      ["post", "/partner/accounts"],
      ["get", "/partner/accounts"],
      ["post", "/partner/accounts/any/invite"],
      ["post", "/partner/accounts/any/checkout"],
      ["get", "/partner/payments"],
      ["post", "/partner/payments"],
      ["post", "/partner/payments/any/confirm"],
      ["post", "/partner/payments/any/reject"],
      ["get", "/partner/nope"],
    ];
    for (const [method, path] of calls) {
      const res = await request(app)[method](path);
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.body.code).toBe("unauthenticated");
    }
  });
});

describe("where the caller check applies by default", () => {
  it("is skipped under the emulators (this suite)", async () => {
    delete process.env.PARTNER_API_AUDIENCE;
    delete process.env.PARTNER_API_CALLERS;
    const res = await partnerGet("/accounts");
    expect(res.status).toBe(200);
  });

  it("is enforced in a deployed function even if an emulator host is set: unconfigured → 503", async () => {
    delete process.env.PARTNER_API_AUDIENCE;
    delete process.env.PARTNER_API_CALLERS;
    process.env.K_SERVICE = "partnerapi"; // Cloud Run's marker
    const res = await partnerGet("/accounts");
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("not_configured");
  });

  it("is enforced in a deployed function: configured but no token → 401", async () => {
    process.env.K_SERVICE = "partnerapi";
    const res = await partnerGet("/accounts");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthenticated");
  });
});
