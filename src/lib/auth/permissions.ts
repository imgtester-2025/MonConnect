/**
 * Role capability matrix (spec §2.1). This mirrors, and never replaces, the
 * database row-level security policies: the UI uses it to decide what to show,
 * and server code uses it as a first check before the database enforces it again.
 *
 * Paid plans are deliberately absent: a subscription never grants moderation
 * privileges or influences ratings (spec §2.1, §8.2).
 */
export const roles = ["member", "business", "moderator", "admin"] as const;
export type Role = (typeof roles)[number];

export const memberStatuses = ["active", "trusted", "approval_required", "suspended", "banned"] as const;
export type MemberStatus = (typeof memberStatuses)[number];

export type Capability =
  | "content.browse"
  | "listing.create"
  | "message.send"
  | "favourite.manage"
  | "route.save"
  | "event.submit"
  | "review.write"
  | "business.create"
  | "business.claim"
  | "advertising.purchase"
  | "moderation.review"
  | "moderation.restrictMember"
  | "admin.configure"
  | "admin.manageRoles"
  | "admin.launchState"
  | "admin.billing";

const memberCaps: Capability[] = [
  "content.browse",
  "listing.create",
  "message.send",
  "favourite.manage",
  "route.save",
  "event.submit",
  "review.write",
];

const capabilityMatrix: Record<Role | "guest", readonly Capability[]> = {
  guest: ["content.browse"],
  member: memberCaps,
  business: [...memberCaps, "business.create", "business.claim", "advertising.purchase"],
  moderator: ["content.browse", "moderation.review", "moderation.restrictMember"],
  admin: [
    "content.browse",
    "moderation.review",
    "moderation.restrictMember",
    "admin.configure",
    "admin.manageRoles",
    "admin.launchState",
    "admin.billing",
  ],
};

/** Capabilities that create or send community content, blocked by suspension/ban. */
const participationCaps = new Set<Capability>([
  "listing.create",
  "message.send",
  "event.submit",
  "review.write",
  "business.create",
  "business.claim",
  "advertising.purchase",
]);

export interface Actor {
  id: string;
  roles: readonly Role[];
  status: MemberStatus;
  emailVerified: boolean;
}

export function capabilitiesFor(actor: Actor | null): Set<Capability> {
  const set = new Set<Capability>(capabilityMatrix.guest);
  if (!actor) return set;
  for (const role of actor.roles) {
    for (const cap of capabilityMatrix[role]) set.add(cap);
  }
  return set;
}

export function can(actor: Actor | null, capability: Capability): boolean {
  if (!capabilitiesFor(actor).has(capability)) return false;
  if (!actor) return true;
  if (participationCaps.has(capability)) {
    if (actor.status === "suspended" || actor.status === "banned") return false;
    if (!actor.emailVerified) return false;
  }
  return true;
}
