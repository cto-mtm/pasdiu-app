// Minimal type surface for the (JS) seed module, so the TypeScript test suite
// can import seedDemoProfile without allowJs. The implementation lives in
// core.mjs; this only describes what the tests touch.
import type { Firestore } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";

export const PROFILE_NAMES: string[];

/** The Ledger's "finished" filter (lib.mjs re-export). */
export const DONE_STATUSES: string[];
/** The workload chart's "open" filter, derived from shared TASK_STATUSES. */
export const ACTIVE_STATUSES: string[];

export interface SeedManifestLine {
  typeId: string;
  quota: number;
  period: "month" | "quarter" | "once";
  delivered: number;
  inProgress: number;
  used: number;
}

export interface SeedManifest {
  profile: string;
  locale: "en" | "es";
  timezone: string;
  workspace: { id: string; name: string };
  workspaces: Array<{ id: string; name: string }>;
  sharedEditorUid: string | null;
  logins: Record<string, { email: string; password: string }>;
  hero: {
    id: string;
    name: string;
    projectId: string;
    openCommentCount: number;
    approvalState: "approved" | "in_review";
    stageCount: number;
  } | null;
  packages: Array<{ id: string; name: string; projectId: string; lines: SeedManifestLine[] }>;
  analytics: {
    clients: number;
    projects: number;
    tasks: number;
    completedTasks: number;
    workloadByUid: Record<string, number>;
    tasksByClient: Record<string, number>;
  };
}

export function seedDemoProfile(args: {
  db: Firestore;
  auth: Auth;
  profile: string;
  now?: Date | number;
  timezone?: string;
  locale?: "en" | "es";
}): Promise<SeedManifest>;
