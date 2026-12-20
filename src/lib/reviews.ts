export type ReviewTarget = "place" | "organisation" | "operator" | "member";
export type ReviewStatus = "awaiting_other" | "held" | "published" | "removed";

export interface ReviewSummary {
  count: number;
  average: number | null;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
  criteria: Record<string, number>;
  criteria_set: string | null;
}
export interface ReviewItem {
  id: string;
  rating: number;
  scores: Record<string, number>;
  title: string | null;
  body: string | null;
  experience_date: string | null;
  route: string | null;
  created_at: string;
  edited_at: string | null;
  origin: "demo" | "genuine";
  mine: boolean;
  author: string | null;
  confirmed_exchange: boolean;
  response: { body: string; created_at: string; updated_at: string } | null;
}
export interface Criterion {
  criteria_set: string;
  key: string;
  label_en: string;
  label_cy: string | null;
  sort: number;
}
export interface MyReview {
  can_review: boolean;
  reason: "sign_in" | "confirm_email" | "own_business" | "removed" | null;
  criteria_set: string | null;
  review: {
    id: string; rating: number; scores: Record<string, number>; title: string | null; body: string | null;
    experience_date: string | null; route: string | null; status: ReviewStatus; visible_at: string | null;
  } | null;
}

/** Share of reviews at each star level, for the distribution bars (0 when there are none). */
export function distributionShares(s: Pick<ReviewSummary, "count" | "distribution">): { stars: number; count: number; share: number }[] {
  return [5, 4, 3, 2, 1].map((stars) => {
    const count = s.distribution[String(stars) as "1"] ?? 0;
    return { stars, count, share: s.count ? Math.round((count / s.count) * 100) : 0 };
  });
}

/** Whole and half stars for display; null (no reviews) draws no stars at all. */
export function starShape(average: number | null): ("full" | "half" | "empty")[] | null {
  if (average === null || average === undefined) return null;
  const v = Math.round(Number(average) * 2) / 2;
  return [1, 2, 3, 4, 5].map((i) => (v >= i ? "full" : v >= i - 0.5 ? "half" : "empty"));
}

/** Scores the form sends: only criteria the member actually rated. */
export function cleanScores(scores: Record<string, number | "">, allowed: string[]): Record<string, number> {
  return Object.fromEntries(Object.entries(scores).filter(([k, v]) => allowed.includes(k) && typeof v === "number" && v >= 1 && v <= 5)) as Record<string, number>;
}

export const criterionLabel = (c: Criterion, locale: string) => (locale === "cy" && c.label_cy ? c.label_cy : c.label_en);
