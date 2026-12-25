import { format, type Dictionary } from "@/lib/i18n";

/** The founding offer as founding_offer() returns it: "taken" is a count of real places given out. */
export interface FoundingOffer {
  open: boolean;
  enabled: boolean;
  places: number;
  taken: number;
  left: number;
  months: number;
  plan: string;
  /** False until launch day, when everyone's free months start. */
  launched: boolean;
  name_en: string;
  name_cy: string;
}

export function monthsText(t: Dictionary, count: number): string {
  return count === 1 ? t.founding.oneMonth : format(t.founding.months, { count });
}

/** "30, 7" → [30, 7]. Null unless it's one to five whole numbers from 1 to 90. */
export function reminderDaysFromInput(value: string): number[] | null {
  const parts = value.split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length < 1 || parts.length > 5 || parts.some((x) => !/^\d{1,2}$/.test(x))) return null;
  const days = [...new Set(parts.map(Number))].sort((a, b) => b - a);
  return days.every((d) => d >= 1 && d <= 90) ? days : null;
}

export type JoinState = "join" | "joined" | "draft" | "suspended" | "editor";

/** What a member can do about one of their businesses on the founding page. The database re-checks it. */
export function joinState(b: { role: string; status: string; joined: boolean }): JoinState {
  if (b.joined) return "joined";
  if (b.status === "suspended") return "suspended";
  if (b.role === "editor") return "editor";
  return b.status === "draft" ? "draft" : "join";
}
