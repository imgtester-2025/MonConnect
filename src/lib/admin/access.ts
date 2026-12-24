import type { MemberStatus, Role } from "@/lib/auth/permissions";

export const adminSections = ["dashboard", "members", "moderation", "commercial", "prospects", "communities", "news", "places", "travel", "radio", "themes", "reviews", "messages", "pass", "interest", "settings", "launch", "audit"] as const;
export type AdminSection = (typeof adminSections)[number];

/** Sections visible to a staff member. The database enforces the same split. */
export function visibleSections(roles: readonly Role[]): AdminSection[] {
  if (roles.includes("admin")) return [...adminSections];
  if (roles.includes("moderator")) return ["dashboard", "members", "moderation", "reviews", "messages"];
  return [];
}

export function isStaffRole(roles: readonly Role[]): boolean {
  return roles.includes("admin") || roles.includes("moderator");
}

/** Statuses a staff member may set. Trusted and banned are administrator decisions. */
export function settableStatuses(roles: readonly Role[]): MemberStatus[] {
  return roles.includes("admin")
    ? ["active", "trusted", "approval_required", "suspended", "banned"]
    : ["active", "approval_required", "suspended"];
}

export type LaunchStage = "demo" | "private_beta" | "soft_launch" | "public_live";
export type Environment = "demo" | "live";

/** Stages allowed for a database's environment (mirrors the launch_state constraints). */
export function allowedStages(environment: Environment): LaunchStage[] {
  return environment === "demo" ? ["demo"] : ["private_beta", "soft_launch", "public_live"];
}

export function confirmationMatches(input: string, stage: LaunchStage): boolean {
  return input.trim() === stage;
}

export function isValidReason(reason: string): boolean {
  return reason.trim().length >= 3;
}

/** Converts a datetime-local input value to an ISO string, or null when empty or in the past. */
export function futureIsoOrNull(value: string, now: Date = new Date()): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date <= now) return null;
  return date.toISOString();
}

export function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return String(error);
}
