import { OAuth2Client } from "google-auth-library";
import { logger } from "firebase-functions/v2";
import { ApiError } from "../helpers/apiErrors.js";

// Who may call the partner API. Server to server only: the caller is the MTM
// partner hub's runtime service account, presenting a Google-signed ID token.
//
// Cloud Run IAM (invoker = the hub's runtime account only on the function) has already refused
// anyone without roles/run.invoker by the time this runs. This is the second
// lock, and the one that says WHICH caller it is: the token must be minted for
// this function (PARTNER_API_AUDIENCE) by a service account on the allow-list
// (PARTNER_API_CALLERS). Both are plain env (functions/.env), not secrets.
// With either unset the API answers 503: it fails closed.
//
// Same pattern as mtmcya-mailer (functions/src/lib/auth.ts).

/** What a verified Google ID token says about its bearer. */
export interface CallerClaims {
  iss?: string;
  email?: string;
  email_verified?: boolean;
}

/** Verifies signature, expiry and audience; throws on any failure. Injected in tests. */
export type TokenVerifier = (idToken: string, audience: string[]) => Promise<CallerClaims | undefined>;

const ACCEPTED_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

let oauthClient: OAuth2Client | undefined;

export const googleTokenVerifier: TokenVerifier = async (idToken, audience) => {
  oauthClient ??= new OAuth2Client();
  return (await oauthClient.verifyIdToken({ idToken, audience })).getPayload();
};

function listOf(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * True in the Functions emulator, and in the integration tests (in-process
 * against the Firestore emulator), where there is no IAM and no Google to mint
 * a token. Never true in a deployed function: FUNCTIONS_EMULATOR is set only by
 * the emulator (which also sets K_SERVICE, so that alone cannot tell the two
 * apart), and a stray FIRESTORE_EMULATOR_HOST does not count on Cloud Run.
 */
export function inEmulator(): boolean {
  if (process.env.FUNCTIONS_EMULATOR === "true") return true;
  return !process.env.K_SERVICE && Boolean(process.env.FIRESTORE_EMULATOR_HOST);
}

/**
 * Throw unless the request comes from an allow-listed caller: 503 when the
 * API is not configured, 401 for a missing or invalid token, 403 for a valid
 * token from a caller that is not on the list. Returns the caller's email.
 */
export async function verifyCaller(authorization: string | undefined, verify: TokenVerifier): Promise<string> {
  // A Cloud Functions v2 function answers on its cloudfunctions.net URL and on
  // the underlying run.app one; `aud` is whichever the caller dialled, so the
  // variable may list both.
  const audience = listOf(process.env.PARTNER_API_AUDIENCE);
  const callers = listOf(process.env.PARTNER_API_CALLERS).map((email) => email.toLowerCase());
  // Checked first, and never skipped: google-auth-library does NOT check the
  // audience when given none, which would accept any Google-signed token.
  if (audience.length === 0 || callers.length === 0) {
    logger.error("partner API called but PARTNER_API_AUDIENCE / PARTNER_API_CALLERS are not set");
    throw new ApiError(503, "partner_api_not_configured");
  }

  const idToken = /^Bearer\s+(\S+)$/i.exec((authorization ?? "").trim())?.[1];
  if (!idToken) throw new ApiError(401, "missing_bearer_token");

  let claims: CallerClaims | undefined;
  try {
    claims = await verify(idToken, audience);
  } catch {
    throw new ApiError(401, "invalid_token");
  }
  if (!claims?.iss || !ACCEPTED_ISSUERS.includes(claims.iss) || claims.email_verified !== true || !claims.email) {
    throw new ApiError(401, "invalid_token");
  }

  const email = claims.email.toLowerCase();
  if (!callers.includes(email)) {
    logger.warn("partner API: caller not on the allow-list", { caller: email });
    throw new ApiError(403, "caller_not_allowed");
  }
  return email;
}
