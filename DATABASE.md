# Database design

PostgreSQL 16 with PostGIS on Supabase. Phase 1 tables exist in
`supabase/migrations/20261220000100_foundation.sql`; later tables are designed here and
added by the phase that needs them. Conventions:

- UUID primary keys (`gen_random_uuid()`), `created_at`/`updated_at` timestamps, `deleted_at`
  for soft deletion where records may need restoring or have legal retention.
- Content tables carry `origin data_origin` (`genuine` | `demo`) defaulting to the
  database's environment; live databases reject `demo` rows.
- **No unrestricted polymorphic references.** Reviews, reports and moderation items use
  one nullable foreign key per target type plus a check that exactly one is set.
- Row-level security is enabled on every table. Policies call `app.has_role()`,
  `app.is_staff()`, `app.is_admin()`, `app.org_role()` and `app.member_status()`.
- English and Welsh text stored side by side (`*_en`, `*_cy`).

## Entity relationship diagram

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "has"
  AUTH_USERS ||--o{ USER_ROLES : "granted"
  ROLES ||--o{ USER_ROLES : ""
  AUTH_USERS ||--|| USER_MODERATION_SETTINGS : "has"
  AUTH_USERS ||--o{ CONSENTS : "records"
  AUTH_USERS ||--o{ NOTIFICATIONS : "receives"
  ORGANISATIONS ||--o{ ORGANISATION_MEMBERS : "team"
  AUTH_USERS ||--o{ ORGANISATION_MEMBERS : "belongs"
  LOCATIONS ||--o{ PROFILES : "locality"
  LOCATIONS ||--o{ LOCATIONS : "parent"

  PLACES }o--|| LOCATIONS : "in"
  PLACES ||--o{ PLACE_CATEGORIES : ""
  CATEGORIES ||--o{ PLACE_CATEGORIES : ""
  PLACES ||--o| ORGANISATIONS : "owned by (after claim)"
  PLACES ||--o{ OPENING_HOURS : ""
  PLACES ||--o{ PLACE_IMAGES : ""
  PLACES ||--o{ SERVICES : ""
  PLACES ||--o{ BUSINESS_CLAIMS : ""
  ORGANISATIONS ||--o{ BUSINESS_CLAIMS : "claims"
  PLACES ||--o{ EVENTS : "venue"
  ORGANISATIONS ||--o{ EVENTS : "organiser"

  AUTH_USERS ||--o{ MARKETPLACE_LISTINGS : "posts"
  CATEGORIES ||--o{ MARKETPLACE_LISTINGS : ""
  MARKETPLACE_LISTINGS ||--o{ LISTING_IMAGES : ""
  MARKETPLACE_LISTINGS ||--o{ CONVERSATIONS : "about"
  CONVERSATIONS ||--o{ MESSAGES : ""
  MARKETPLACE_LISTINGS ||--o| MARKETPLACE_EXCHANGES : "completed by"
  AUTH_USERS ||--o{ FAVOURITES : ""
  AUTH_USERS ||--o{ SAVED_SEARCHES : ""

  ORGANISATIONS ||--o{ SUBSCRIPTIONS : ""
  SUBSCRIPTION_PLANS ||--o{ PLAN_ENTITLEMENTS : ""
  SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : ""
  SUBSCRIPTIONS ||--o{ PAYMENTS : ""
  ORGANISATIONS ||--o{ ADVERTISING_CAMPAIGNS : ""
  ADVERTISING_CAMPAIGNS ||--o{ ADVERTISEMENTS : "creatives"
  PLACEMENTS ||--o{ ADVERTISING_CAMPAIGNS : ""
  ADVERTISEMENTS ||--o{ AD_EVENTS : "impressions/clicks"

  TRANSPORT_OPERATORS ||--o{ ROUTES : ""
  ROUTES ||--o{ TRIPS : ""
  TRIPS ||--o{ DEPARTURES : ""
  STOPS ||--o{ DEPARTURES : ""
  TRIPS ||--o{ VEHICLE_POSITIONS : ""
  TRANSPORT_FEED_STATUS }o--|| DATA_SOURCES : ""

  REVIEWS }o--o| PLACES : "target"
  REVIEWS }o--o| MARKETPLACE_EXCHANGES : "target"
  REVIEWS }o--o| TRANSPORT_OPERATORS : "target"
  REVIEWS ||--o{ REVIEW_SCORES : ""
  REVIEW_CRITERIA ||--o{ REVIEW_SCORES : ""
  REVIEWS ||--o| REVIEW_RESPONSES : ""

  DATA_SOURCES ||--o{ SOURCE_RECORDS : ""
  SOURCE_RECORDS }o--o| PLACES : "matched to"
  REPORTS ||--o{ MODERATION_ACTIONS : ""
  MODERATION_QUEUE ||--o{ MODERATION_ACTIONS : ""
```

## Tables by domain

### Identity (Phase 1, built)

| Table | Key / uniqueness | Notes | Access |
| --- | --- | --- | --- |
| `profiles` | PK = `auth.users.id` | Display name (2–60), locality, preferred locale, origin | Public read (not deleted); owner updates; staff read all |
| `roles` | PK `code` | member, business, moderator, admin | Public read |
| `user_roles` | PK (`user_id`, `role`) | Granted by admins only; audited | Own + staff read; admin write |
| `user_moderation_settings` | PK `user_id` | Status, reason (required when restricted), expiry | Own + staff read; staff update; audited |
| `consents` | PK `id`; idx (`user_id`, `consent_type`, `recorded_at`) | Append-only history of terms/privacy/marketing consent | Own + admin |
| `organisations` | PK `id` | Separate from people and from subscriptions; origin | Public read; creator inserts; owners/managers/admin update |
| `organisation_members` | PK (`organisation_id`, `user_id`) | owner / manager / editor; audited | Members + staff read; owner/admin write |
| `notifications` | unique (`user_id`, `dedupe_key`) | Deduplicated in-app notifications | Own only |

New accounts are bootstrapped by `app.handle_new_user()`: profile, `member` role,
moderation row and consent records. Roles are never read from sign-up metadata.

### Reference and configuration (Phase 1, built)

`locations` (unique `slug`, GiST on `point`, trigram on English/Welsh/aliases),
`categories` (unique `module`+`slug`, `requires_approval`, `prohibited`),
`site_settings` (key/value JSON, `is_public`), `feature_flags`, `translations`
(PK `key`+`locale`, `reviewed_by_fluent_speaker`), `launch_state` (singleton; environment
+ stage with constraints). `search_locations(q)` searches all place names.

### Governance and launch (Phase 1 built; Phase 2–3 extend)

- `audit_logs`: identity PK, append-only (update/delete/truncate blocked by trigger),
  written by triggers on roles, moderation settings, organisation members, settings,
  flags and launch state. Admin read only.
- `interest_registrations`: unique email (citext), verification and unsubscribe token hashes
  (never the tokens), expiry, send counts, hashed IP for rate limiting, locality, topics, interest
  type, locale, consent version. Written only by the `interest` Edge Function (service role);
  confirmed, unsubscribed or deleted through token functions; admins see aggregates.
- `beta_invitations`, `demo_data_registry`, `migration_runs`.
- `reports`, `moderation_queue`, `moderation_actions` (Phase 2, built): one FK per target type with a
  `num_nonnulls(...) = 1` check, one open report per reporter and target, append-only actions.
  Staff operations go through audited functions (`moderation_*`, `admin_*`).
- Phase 6 adds `data_sources`, `data_import_logs`, `source_records` (provider, provider
  record ID, licence, fetched_at, payload, match status, field overrides).

### Discovery (Phase 5–6)

One **`places`** table for every business, venue and attraction (no duplicate directory
records), with `place_categories` linking it to Eat & Drink, Places to Visit and Business
categories. Columns include names/summaries in both languages, address, `point`
(geography), service area (geography polygon), contact channels, price band,
accessibility/family/dog/dietary facilities (typed booleans + JSON), `last_verified_at`,
`source_record_id`, `claimed_by_organisation_id`, `origin`. `opening_hours` rows per
weekday/season with `verified` flag (open-now shown only when verified). `business_claims`
with evidence, status and reviewer. `events` with recurrence rule, status
(scheduled/cancelled/postponed), moderation state.

### Classifieds (Phase 4)

`marketplace_listings` with `kind` (`freebay` | `for_sale`), `status` enum (draft,
awaiting_approval, published, reserved, collected, sold, withdrawn, expired, rejected,
removed) and a check that Freebay rows have no price; price in pence for For Sale;
collection locality (never a home address); expiry. `marketplace_exchanges` has a unique
`listing_id` (an item can't be claimed twice), seller and receiver confirmations, and a
`disputed` state. `conversations` unique per (`listing_id`, `buyer_id`); `messages` with
rate limiting by trigger. `favourites`, `saved_searches`, `listing_images` (max from
settings).

### Commercial (Phase 5)

`subscription_plans` (features and limits) separate from billing identifiers
(`stripe_price_id` per interval); `plan_entitlements`; `subscriptions` written **only**
by the Stripe webhook function; `payments`; `promo_codes`; `placements`,
`advertising_campaigns`, `advertisements`, `ad_events` (impression/click with dedupe hash
and bot flag). No commercial table is referenced by review or moderation logic.

### Travel (Phase 7)

`transport_operators`, `routes`, `stops` (NaPTAN ATCO code unique), `trips`,
`departures` (scheduled and predicted times, platform, status), `vehicle_positions`
(position status `live` | `estimated`, reported_at, source; **retained 24 hours**),
`transport_alerts` (official vs community), `favourite_routes`, `transport_feed_status`
(last success, freshness threshold, circuit-breaker state).

### Reputation (Phase 8)

`reviews` with nullable `place_id`, `exchange_id`, `operator_id` and
`check (num_nonnulls(place_id, exchange_id, operator_id) = 1)`; unique
(`exchange_id`, `author_id`) for one review per party; hidden until both parties submit
or the window closes. `review_criteria`, `review_scores`, `review_responses`,
`review_reports`, `reputation_stats` (count, average, distribution; null average when
there are no reviews, never zero).

## Retention

| Data | Retention |
| --- | --- |
| Vehicle positions | 24 hours |
| Messages | Life of the conversation; deleted with the account (counterparty keeps a "deleted member" placeholder) |
| Audit logs | 6 years, append-only |
| Interest registrations | Until unsubscribe + deletion request, or 12 months after launch without activation |
| Ad events | Raw 13 months, then aggregated |
| Deleted accounts | Soft-deleted 30 days for recovery, then purged; data export available beforehand |
