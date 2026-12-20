import type { MemberStatus } from "@/lib/auth/permissions";

/**
 * Publication decision after a submission (spec §9.1). Pure function so it can be
 * unit tested and reused by every module; the configuration comes from the
 * database (site settings, category and member settings), never from code.
 */
export type ContentKind = "listing" | "event" | "business" | "advertisement" | "review";

export interface PolicyConfig {
  /** Approval required for everything (e.g. during private beta). */
  globalApproval: boolean;
  /** Approval required per content kind. */
  moduleApproval: Partial<Record<ContentKind, boolean>>;
}

export interface Submission {
  kind: ContentKind;
  authorStatus: MemberStatus;
  categoryRequiresApproval: boolean;
  categoryProhibited: boolean;
  quotaExceeded: boolean;
  /** Automated signals (duplicate, suspicious link, keyword). A flag is not proof of misconduct. */
  flags: string[];
  /** Mandatory safety rules failed (e.g. unsafe link or file). Never bypassed. */
  safetyViolations: string[];
}

export type PublicationOutcome =
  | { action: "reject"; reasons: string[] }
  | { action: "queue"; reasons: string[] }
  | { action: "publish" };

export function decidePublication(submission: Submission, config: PolicyConfig): PublicationOutcome {
  const { authorStatus } = submission;

  // Suspensions, bans and mandatory safety rules apply to everyone, trusted or not.
  if (authorStatus === "suspended" || authorStatus === "banned") {
    return { action: "reject", reasons: [`account_${authorStatus}`] };
  }
  if (submission.categoryProhibited) return { action: "reject", reasons: ["category_prohibited"] };
  if (submission.safetyViolations.length > 0) {
    return { action: "reject", reasons: submission.safetyViolations.map((v) => `safety:${v}`) };
  }
  if (submission.quotaExceeded) return { action: "reject", reasons: ["quota_exceeded"] };

  const reasons: string[] = [];
  if (authorStatus === "approval_required") reasons.push("member_approval_required");
  if (config.globalApproval) reasons.push("global_approval");
  if (config.moduleApproval[submission.kind]) reasons.push(`module_approval:${submission.kind}`);
  if (submission.categoryRequiresApproval) reasons.push("category_approval");
  // Flags send content to a human; trusted members skip routine approval, not flags.
  for (const flag of submission.flags) reasons.push(`flag:${flag}`);

  if (authorStatus === "trusted") {
    const routine = new Set(["global_approval", `module_approval:${submission.kind}`, "category_approval"]);
    const remaining = reasons.filter((r) => !routine.has(r));
    return remaining.length ? { action: "queue", reasons: remaining } : { action: "publish" };
  }

  return reasons.length ? { action: "queue", reasons } : { action: "publish" };
}
