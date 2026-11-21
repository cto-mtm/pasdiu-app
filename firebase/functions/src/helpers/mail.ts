import { GoogleAuth } from "google-auth-library";
import { logger } from "firebase-functions/v2";

// Outbound email — the ONLY module that talks to mtmcya-mailer (the shared MTM
// mail service; contract in docs/mtmcya-mailer.md). One HTTPS POST with a
// Google ID token; the mailer queues and answers 202, SES delivers seconds
// later. No SMTP, no API keys, no `mail` collection in this project.
//
// Rules the callers must keep (see the doc): never put untrusted input in
// `to`, one recipient per personal message, always pass an idempotencyKey
// derived from the business event, and never let a mail failure fail the
// user's action. Logs carry `kind`/`mailId`/error codes only — never
// recipients, subjects or bodies.

export interface SendMailInput {
  to: string | string[]; // 1–10; one recipient per personal message
  subject: string; // 1–200 chars
  text: string; // required plain-text version (≤ 256 KB)
  html?: string; // our own rendered template (≤ 256 KB), sent as-is
  kind: string; // /^[a-z0-9-]{1,40}$/ e.g. 'staff-invite'
  idempotencyKey?: string; // ≤ 128 chars; same key + different content → 409
  from?: string; // must be allowed for this project; default no-reply@pasdiu.com
  fromName?: string; // display name override, ≤ 64
  replyTo?: string; // omit only when nobody should answer
  unsubscribeTopic?: string; // optional-notification topics only; needs exactly one `to`
}

export type SendMailResult =
  | { ok: true; mailId: string; duplicate: boolean }
  | { ok: true; suppressed: true } // recipient unsubscribed from this topic; nothing sent
  | { ok: false; status: number; error: string };

/**
 * Mailer endpoint, or "" when mail is disabled. Read lazily (tests toggle it).
 * The functions emulator loads functions/.env too, so MAILER_URL is set there
 * — local dev must still never send real mail, hence the emulator guard.
 */
function mailerUrl(): string {
  if (process.env.FUNCTIONS_EMULATOR === "true") return "";
  return process.env.MAILER_URL ?? "";
}

/**
 * Running on Cloud Run. K_SERVICE alone does not say so: the functions emulator
 * sets it too, so the emulator's own marker has to be ruled out.
 */
function deployed(): boolean {
  return Boolean(process.env.K_SERVICE) && process.env.FUNCTIONS_EMULATOR !== "true";
}

let auth: GoogleAuth | undefined;
function googleAuth(): GoogleAuth {
  return (auth ??= new GoogleAuth());
}

/**
 * True when the result is the intended local-dev no-op (emulator/tests, no
 * mailer) rather than a real failure. Deployed (K_SERVICE), an unconfigured
 * mailer IS a failure.
 */
export function isLocalMailSkip(result: SendMailResult): boolean {
  return !deployed() && !result.ok && result.error === "mailer_not_configured";
}

/**
 * Queue an email. Never throws — email must not break the caller's flow.
 * Retries once on network errors / 5xx; safe because of idempotencyKey.
 */
export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const url = mailerUrl();
  if (!url) {
    // Local dev / emulator / tests: don't send real mail. Deployed (K_SERVICE
    // is Cloud Run's marker) it means functions/.env lost MAILER_URL — loud.
    if (deployed()) {
      logger.error("mail skipped: MAILER_URL is not set in production", { kind: input.kind });
    } else {
      logger.info("mail skipped (mailer not configured)", { kind: input.kind });
    }
    return { ok: false, status: 0, error: "mailer_not_configured" };
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const client = await googleAuth().getIdTokenClient(url);
      const res = await client.request<{ mailId: string; duplicate?: boolean; suppressed?: boolean; error?: string }>({
        url,
        method: "POST",
        data: input,
        validateStatus: () => true, // handle every status below
      });

      if (res.status === 200 && res.data?.suppressed) {
        logger.info("mail suppressed (recipient unsubscribed)", { kind: input.kind });
        return { ok: true, suppressed: true };
      }
      if ((res.status === 202 || res.status === 200) && typeof res.data?.mailId === "string") {
        const duplicate = res.data.duplicate === true;
        logger.info("mail queued", { kind: input.kind, mailId: res.data.mailId, duplicate });
        return { ok: true, mailId: res.data.mailId, duplicate };
      }
      if (res.status >= 500 && attempt === 1) continue;

      // 403 from Cloud Run is an HTML page, not JSON — no `error` field.
      const error = (typeof res.data === "object" && res.data?.error) || `http_${res.status}`;
      logger.warn("mail rejected", { kind: input.kind, status: res.status, error });
      return { ok: false, status: res.status, error };
    } catch (err) {
      if (attempt === 1) continue;
      logger.warn("mail request failed", { kind: input.kind, error: (err as Error).message });
      return { ok: false, status: 0, error: "network_error" };
    }
  }
  return { ok: false, status: 0, error: "unreachable" };
}
