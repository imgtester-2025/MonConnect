import type { Dictionary } from "@/lib/i18n";
import { format } from "@/lib/i18n";

/** What the moderation bot looks for. The database holds the rules; these are only their names. */
export const strikeCategories = ["sexual", "swearing", "weapons", "drugs", "animals", "scams"] as const;
export const botCategories = [...strikeCategories, "child_safety"] as const;
export type BotCategory = (typeof botCategories)[number];

const isCategory = (value: string | undefined): value is BotCategory => (botCategories as readonly string[]).includes(value ?? "");

export interface ListingCheck {
  status: string;
  reasons: string[];
  matched: string[];
  reason_en: string | null;
  reason_cy: string | null;
}

export interface Strike {
  id: string;
  category: BotCategory;
  title: string;
  created_at: string;
  expires_at: string | null;
  automatic: boolean;
  removed: boolean;
  matched: string[];
  reason_en: string | null;
  reason_cy: string | null;
  appealed_at: string | null;
  appeal_decision: "kept" | "removed" | null;
  appeal_note: string | null;
}

/** What `my_moderation()` returns. */
export interface MyModeration {
  status: string;
  active: number;
  approval_at: number;
  ban_at: number;
  strikes: Strike[];
  listing: ListingCheck | null;
}

export type ListingOutcome =
  | { kind: "live" | "checking" | "held" | "heldPhotos" | "heldMember" | "heldFirst" }
  | { kind: "blocked"; category: BotCategory; fixable: boolean };

/** What to tell a member about their listing, or null when the bot has nothing to say. */
export function listingOutcome(check: ListingCheck | null): ListingOutcome | null {
  if (!check) return null;
  if (check.status === "published") return { kind: "live" };
  const category = check.reasons.map((r) => (r.startsWith("bot:") ? r.slice(4) : undefined)).find(isCategory);
  if (check.status === "draft" || check.status === "rejected") {
    return category ? { kind: "blocked", category, fixable: check.status === "draft" } : null;
  }
  if (check.status !== "awaiting_approval") return null;
  if (check.reasons.includes("bot:checking")) return { kind: "checking" };
  if (check.reasons.length === 1 && check.reasons[0] === "bot:photos") return { kind: "heldPhotos" };
  if (check.reasons.includes("member_approval_required")) return { kind: "heldMember" };
  if (check.reasons.length === 1 && check.reasons[0] === "flag:first_listing") return { kind: "heldFirst" };
  return { kind: "held" };
}

/** A queue reason in words. Unknown ones are shown as they are, so nothing is hidden from staff. */
export function reasonText(t: Dictionary, reason: string): string {
  const q = t.moderation.queue;
  if (reason in q.reasons) return q.reasons[reason as keyof typeof q.reasons];
  const [source, category] = reason.split(":");
  if (!isCategory(category)) return reason;
  if (source === "bot") return format(q.unsureAbout, { category: t.moderation.categories[category] });
  if (source === "bot_suggests") return format(q.wouldBlock, { category: t.moderation.categories[category] });
  return reason;
}

export interface BotNumbers {
  approvalAt: number;
  banAt: number;
  days: number;
  monthly: number;
}

/** The same limits the database enforces. */
export function numbersValid(n: BotNumbers): boolean {
  const whole = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  return whole(n.approvalAt, 1, 9) && whole(n.banAt, n.approvalAt + 1, 10) && whole(n.days, 0, 3650) && whole(n.monthly, 0, 100_000);
}
