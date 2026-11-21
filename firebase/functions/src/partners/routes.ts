import express from "express";
import type { NextFunction, Request, Response } from "express";
import { logger } from "firebase-functions/v2";
import { CreateAccountRequest, PartnerCheckoutRequest } from "@pasdiu/shared";
import { ApiError } from "../helpers/apiErrors.js";
import { createAccount, listAccounts, resendOwnerInvite } from "./accounts.js";
import { googleTokenVerifier, inEmulator, verifyCaller } from "./auth.js";
import type { TokenVerifier } from "./auth.js";
import { checkoutUrl } from "./checkout.js";
import { listPayments } from "./payments.js";

// The partner API's Express app: the seven routes of the hub's contract (§5),
// thin — parse, call, answer. Every non-2xx is `{ error, code }`; handlers
// throw the repo's ApiError and the status picks the contract's code.

const CODE_BY_STATUS: Record<number, string> = {
  400: "invalid",
  401: "unauthenticated",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "unsupported",
  503: "not_configured",
};

function fail(res: Response, status: number, error: string): void {
  // The one 409 with its own code: the hub branches on it.
  const code = error === "email_exists" ? "email_exists" : CODE_BY_STATUS[status] ?? "internal";
  res.status(status).json({ error, code });
}

function failWith(res: Response, err: unknown): void {
  if (err instanceof ApiError) return fail(res, err.status, err.message);
  logger.error("partner api error", err);
  fail(res, 500, "internal_error");
}

/** Express 4 does not catch async errors — the partner API's asyncHandler, answering in its envelope. */
function handler(run: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response): void => {
    run(req, res).catch((err: unknown) => failWith(res, err));
  };
}

/** The `since` cursor: an ISO instant, inclusive. Absent = from the beginning. */
function sinceOf(req: Request): Date {
  const raw = req.query.since;
  if (raw === undefined) return new Date(0);
  const since = typeof raw === "string" ? new Date(raw) : new Date(NaN);
  if (Number.isNaN(since.getTime())) throw new ApiError(400, "invalid_since");
  return since;
}

export interface PartnerAppOptions {
  /** Verify the caller's token. Default: on everywhere except the emulator and tests. */
  enforceAuth?: boolean;
  /** Token verifier, injectable so the deny paths are testable without Google. */
  verifyToken?: TokenVerifier;
}

export function createPartnerApp({
  enforceAuth,
  verifyToken = googleTokenVerifier,
}: PartnerAppOptions = {}): express.Express {
  const app = express();

  app.use((req: Request, res: Response, next: NextFunction) => {
    // Decided per request, so nothing about where the module was loaded can leave the door open.
    if (!(enforceAuth ?? !inEmulator())) return next();
    verifyCaller(req.headers.authorization, verifyToken).then(
      () => next(),
      (err: unknown) => failWith(res, err)
    );
  });
  app.use(express.json());

  const router = express.Router();

  // POST /partner/accounts — open a workspace for a customer and invite its owner.
  router.post(
    "/accounts",
    handler(async (req, res) => {
      const body = CreateAccountRequest.safeParse(req.body);
      if (!body.success) throw new ApiError(400, "invalid_body");
      res.status(201).json(await createAccount(body.data));
    })
  );

  // GET /partner/accounts?since= — attributed accounts changed since the cursor.
  router.get(
    "/accounts",
    handler(async (req, res) => {
      res.json({ accounts: await listAccounts(sinceOf(req)) });
    })
  );

  // POST /partner/accounts/:id/invite — send the owner invite again.
  router.post(
    "/accounts/:id/invite",
    handler(async (req, res) => {
      await resendOwnerInvite(req.params.id);
      res.status(204).send();
    })
  );

  // POST /partner/accounts/:id/checkout — a payment link for that workspace.
  router.post(
    "/accounts/:id/checkout",
    handler(async (req, res) => {
      const body = PartnerCheckoutRequest.safeParse(req.body);
      if (!body.success) throw new ApiError(400, "invalid_body");
      res.json({ url: await checkoutUrl(req.params.id, body.data.plan, body.data.interval) });
    })
  );

  // GET /partner/payments?since= — collected payments on attributed accounts.
  router.get(
    "/payments",
    handler(async (req, res) => {
      res.json({ payments: await listPayments(sinceOf(req)) });
    })
  );

  // The manual rail (a payment the partner reports, then ops confirms or
  // rejects). Pasdiu collects by card only.
  const noManualRail = handler(async () => {
    throw new ApiError(422, "manual_rail_unsupported");
  });
  router.post("/payments", noManualRail);
  router.post("/payments/:id/confirm", noManualRail);
  router.post("/payments/:id/reject", noManualRail);

  app.use("/partner", router);

  app.use((_req, res) => fail(res, 404, "route_not_found"));
  // A body that is not valid JSON lands here (express.json()).
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status;
    if (status === 400) return fail(res, 400, "invalid_body");
    failWith(res, err);
  });

  return app;
}
