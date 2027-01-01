import type { MemberStatus, Role } from "@/lib/auth/permissions";

export const adminSections = ["dashboard", "members", "moderation", "bot", "commercial", "prospects", "communities", "news", "jobs", "places", "travel", "radio", "themes", "menu", "reviews", "messages", "feedback", "pass", "interest", "settings", "launch", "audit", "visitors"] as const;
export type AdminSection = (typeof adminSections)[number];

/** Sections visible to a staff member. The database enforces the same split. */
export function visibleSections(roles: readonly Role[], isMainAdmin = false): AdminSection[] {
  if (roles.includes("admin")) return adminSections.filter((s) => s !== "visitors" || isMainAdmin);
  if (roles.includes("moderator")) return ["dashboard", "members", "moderation", "reviews", "messages"];
  return [];
}

/** The admin menu. Every section sits in one group; the dashboard stands alone above them. */
export const adminGroups = [
  { key: "community", sections: ["messages", "feedback", "moderation", "bot", "reviews", "members"] },
  { key: "content", sections: ["news", "jobs", "places", "communities", "travel", "radio"] },
  { key: "money", sections: ["commercial", "prospects", "interest", "pass"] },
  { key: "site", sections: ["visitors", "menu", "themes", "settings", "launch", "audit"] },
] as const satisfies readonly { key: string; sections: readonly AdminSection[] }[];

/** The menu for a staff member, leaving out groups with nothing in them for that person. */
export function visibleGroups(roles: readonly Role[], isMainAdmin = false) {
  const visible = visibleSections(roles, isMainAdmin);
  return adminGroups
    .map(({ key, sections }) => ({ key, sections: sections.filter((s) => visible.includes(s)) as AdminSection[] }))
    .filter((g) => g.sections.length > 0);
}

export function adminPath(section: AdminSection): string {
  return section === "dashboard" ? "admin" : `admin/${section}`;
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
