import type { AdminSection, LaunchStage } from "@/lib/admin/access";

/** What `admin_dashboard()` returns. Null or missing: not for this person, or not known. */
export interface AdminCounts {
  generated_at: string;
  stage: LaunchStage;
  maintenance_mode: boolean;
  members_total: number;
  members_new_7d: number;
  members_restricted: number;
  signups_waiting?: number | null;
  organisations_total: number;
  reports_open: number;
  queue_pending: number;
  appeals_waiting?: number | null;
  listings_live: number;
  listings_awaiting: number;
  exchanges_confirmed: number;
  businesses_published?: number;
  claims_pending?: number | null;
  campaigns_pending?: number | null;
  campaigns_live?: number | null;
  subscriptions_paid?: number | null;
  subscriptions_complimentary?: number | null;
  interest_total: number | null;
  interest_verified: number | null;
  radio_waiting?: number | null;
  residents_waiting?: number | null;
  card_orders_waiting?: number | null;
  card_partners_waiting?: number | null;
  feeds_failing?: number | null;
  jobs_failing?: number | null;
  booking_links_waiting?: number | null;
  listings_to_check?: number | null;
  gems_waiting?: number | null;
  explore_prices_due?: number | null;
  feedback_new?: number | null;
  event_pictures_waiting?: number | null;
}

export type WaitingKey = "messages" | "feedback" | "signups" | "reports" | "queue" | "appeals" | "claims" | "campaigns" | "radio" | "residents" | "cards" | "partners" | "feeds" | "jobs" | "bookings" | "gems" | "spotPrices" | "listings" | "eventPictures";
export interface Waiting {
  key: WaitingKey;
  section: AdminSection;
  /** The part of the page where it is dealt with (see `adminTools`). */
  tool?: string;
  count: number;
}

/** Everything waiting for a member of staff, people first. Items at zero are left out. */
export function waitingItems(counts: AdminCounts | null, unreadMessages: number): Waiting[] {
  const all: (Omit<Waiting, "count"> & { count: number | null | undefined })[] = [
    { key: "messages", section: "messages", count: unreadMessages },
    { key: "signups", section: "members", tool: "waiting", count: counts?.signups_waiting },
    { key: "feedback", section: "feedback", tool: "inbox", count: counts?.feedback_new },
    { key: "reports", section: "moderation", tool: "reports", count: counts?.reports_open },
    { key: "queue", section: "moderation", tool: "queue", count: counts?.queue_pending },
    { key: "appeals", section: "bot", tool: "appeals", count: counts?.appeals_waiting },
    { key: "claims", section: "commercial", tool: "claims", count: counts?.claims_pending },
    { key: "campaigns", section: "commercial", tool: "adverts", count: counts?.campaigns_pending },
    { key: "residents", section: "pass", tool: "residents", count: counts?.residents_waiting },
    { key: "cards", section: "pass", tool: "orders", count: counts?.card_orders_waiting },
    { key: "partners", section: "pass", tool: "partners", count: counts?.card_partners_waiting },
    { key: "radio", section: "radio", tool: "tracks", count: counts?.radio_waiting },
    { key: "eventPictures", section: "news", tool: "posters", count: counts?.event_pictures_waiting },
    { key: "feeds", section: "news", tool: "feeds", count: counts?.feeds_failing },
    { key: "jobs", section: "jobs", tool: "feed", count: counts?.jobs_failing },
    { key: "bookings", section: "places", tool: "bookings", count: counts?.booking_links_waiting },
    { key: "gems", section: "places", tool: "explore", count: counts?.gems_waiting },
    { key: "spotPrices", section: "places", tool: "explore", count: counts?.explore_prices_due },
    { key: "listings", section: "prospects", tool: "directory", count: counts?.listings_to_check },
  ];
  return all.filter((w): w is Waiting => (w.count ?? 0) > 0);
}

/** Waiting totals per section, for the menu. */
export function waitingBySection(items: readonly Waiting[]): Partial<Record<AdminSection, number>> {
  const out: Partial<Record<AdminSection, number>> = {};
  for (const { section, count } of items) out[section] = (out[section] ?? 0) + count;
  return out;
}

const sectionTables: Partial<Record<AdminSection, readonly string[]>> = {
  members: ["user_roles", "user_moderation_settings", "signup_approvals"],
  messages: ["support_threads"],
  feedback: ["feedback_outcomes"],
  bot: ["moderation_rules", "moderation_strikes"],
  commercial: ["organisations", "organisation_members", "advertising_campaigns", "business_claims", "subscriptions", "plan_prices", "placements", "founding_members", "promo_codes", "charity_years", "charity_donations", "donation_accounts", "offline_revenue"],
  prospects: ["business_prospects", "prospect_feed"],
  communities: ["communities", "councillors", "community_services", "help_lines", "history_entries", "history_links", "welsh_resources"],
  news: ["feed_sources", "feed_schedule", "community_updates", "events", "event_posters", "event_picture_requests", "magazine", "magazine_editions", "magazine_stockists"],
  jobs: ["jobs", "job_feed"],
  places: ["places", "place_bookings", "booking_schedule", "explore_spots"],
  travel: ["transport_stops", "rail_stations", "travel_links", "ferry_sailings", "transport_operators"],
  radio: ["radio_station", "radio_tracks"],
  reviews: ["review_criteria"],
  themes: ["site_themes"],
  pass: ["pass_orders", "pass_options", "pass_designs", "resident_applications", "pass_business_interest"],
  settings: ["site_settings", "feature_flags", "categories", "translations"],
  launch: ["launch_state", "beta_invitations", "migration_runs"],
};

/** The admin page an audit entry belongs to; the audit log itself when there's no better home. */
export function auditSection(entityType: string): AdminSection {
  for (const [section, tables] of Object.entries(sectionTables)) if (tables.includes(entityType)) return section as AdminSection;
  return "audit";
}

export function auditVerb(action: string): "added" | "changed" | "removed" {
  if (action === "insert") return "added";
  return action === "delete" ? "removed" : "changed";
}

export interface AuditEntry {
  id: number;
  actor_id: string;
  action: string;
  entity_type: string;
  reason: string | null;
  created_at: string;
}

/** The newest changes, one line per action: some actions write several audit entries at the same moment. */
export function latestChanges(entries: readonly AuditEntry[], limit = 6): AuditEntry[] {
  const seen = new Map<string, AuditEntry>();
  for (const e of entries) {
    const key = `${e.actor_id} ${e.created_at} ${auditSection(e.entity_type)}`;
    const kept = seen.get(key);
    // Keep the entry that says why.
    if (!kept || (!kept.reason && e.reason)) seen.set(key, e);
  }
  return [...seen.values()].slice(0, limit);
}
