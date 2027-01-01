# Database design

PostgreSQL 16 with PostGIS on Supabase. Phase 1 tables exist in
`supabase/migrations/20261220000100_foundation.sql`; later tables are designed here and
added by the phase that needs them. Conventions:

- UUID primary keys (`gen_random_uuid()`), `created_at`/`updated_at` timestamps, `deleted_at`
  for soft deletion where records may need restoring or have legal retention.
- Content tables carry `origin data_origin` (`genuine` | `demo`) defaulting to
  `genuine`; live databases reject `demo` rows.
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
| `signup_approvals` | PK `user_id` | Accounts held at sign-up: waiting, approved or declined, reason (required when declined), who and when, and `by_email` while an emailed code is the only thing that approved it | Own state and reason; staff through `admin_signups` and `admin_decide_signup`; audited |
| `listing_codes` | PK `id`; idx (`listing_id`, `created_at`) | One row per code emailed for a listing: hash, tries (five), expiry (an hour), when confirmed. Daily limits in `signups.listing_codes_per_day` and `signups.listing_codes_all_per_day` | No direct access; `listing-code` Edge Function sends, `marketplace_confirm_listing` checks |
| `welcome_messages` | PK `user_id` | One row once a member's welcome message is sent, or an admin chose not to send it; links to the conversation. The primary key is what stops a second one | No direct access; administrators through `admin_welcome`, `admin_set_welcome`, `admin_skip_welcome` |
| `consents` | PK `id`; idx (`user_id`, `consent_type`, `recorded_at`) | Append-only history of terms/privacy/marketing consent | Own + admin |
| `organisations` | PK `id` | Separate from people and from subscriptions; origin | Public read; creator inserts; owners/managers/admin update |
| `organisation_members` | PK (`organisation_id`, `user_id`) | owner / manager / editor; audited | Members + staff read; owner/admin write |
| `notifications` | unique (`user_id`, `dedupe_key`) | Deduplicated in-app notifications | Own only |

New accounts are bootstrapped by `app.handle_new_user()`: profile, `member` role,
moderation row and consent records. Roles are never read from sign-up metadata.
`app.hold_signup()` then adds a `signup_approvals` row while the `signups.approval` flag is on, unless the account
came with a valid invitation. No row means the account was never held. While `signups.email_approval` is on (it starts
off), `app.approve_by_email()` approves a waiting account when Supabase Auth confirms its email address. Until staff
authenticate that member (`admin_decide_signup`), `marketplace_submit_listing` needs a confirmed `listing_codes` row for
each listing. `app.listing_review_reasons` holds a listing from anyone with an open report, whoever approved them.

### Reference and configuration (Phase 1, built)

`locations` (unique `slug`, GiST on `point`, trigram on English/Welsh/aliases),
`categories` (unique `module`+`slug`, `requires_approval`, `prohibited`),
`site_settings` (key/value JSON, `is_public`), `feature_flags`, `translations`
(PK `key`+`locale`, `reviewed_by_fluent_speaker`), `launch_state` (singleton; environment
+ stage with constraints). `search_locations(q)` searches all place names.

`site_search(p_query, p_section, p_limit, p_offset)` answers the search box in the header. It returns towns, places,
events, businesses, listings and jobs as separate groups, runs with the visitor's own access, and shows everyone only what
is public. Jobs come through `app.search_jobs`, which carries no total because Adzuna's terms don't allow one. A new
section to search needs a branch here and an entry in `searchSections` (`src/lib/search.ts`); a new kind of place or
event needs its everyday names in `app.search_terms`.

The site's own social pages are in `site_settings` (`social.links`). A trigger, `app.check_social_links`, accepts only
https addresses on each network; an empty address is hidden on the site.

The main menu's order, names and groups are in `site_settings` (`menu.main`); `{}` is the menu in `src/lib/routes.ts`.
A trigger, `app.check_main_menu`, checks its shape. `src/lib/menu.ts` reads it, adds pages built since it was saved
to their usual group and drops pages that no longer exist.

### Governance and launch (Phase 1 built; Phase 2–3 extend)

- `audit_logs`: identity PK, append-only (update/delete/truncate blocked by trigger),
  written by triggers on roles, moderation settings, organisation members, settings,
  flags and launch state. Admin read only.
- `interest_registrations`: unique email (citext), verification and unsubscribe token hashes
  (never the tokens), expiry, send counts, hashed IP for rate limiting, locality, topics, interest
  type, locale, consent version. Written only by the `interest` Edge Function (service role);
  confirmed, unsubscribed or deleted through token functions; admins see aggregates.
- `beta_invitations`: one-use joining links (hash only), the business each was made for, expiry
  (`invitations.days`), when used or cancelled. No email address is needed. Written by `admin_create_invitation`,
  `admin_revoke_invitation` and `app.check_invitation`; admin read only.
- `demo_data_registry`, `migration_runs`.
- `reports`, `moderation_queue`, `moderation_actions` (Phase 2, built): one FK per target type with a
  `num_nonnulls(...) = 1` check, one open report per reporter and target, append-only actions.
  Staff operations go through audited functions (`moderation_*`, `admin_*`).
- Phase 6 adds `data_sources`, `data_import_logs`, `source_records` (provider, provider
  record ID, licence, fetched_at, payload, match status, field overrides).

### Eat & Drink, Places to Visit and Sport & Leisure (built)

`places` holds every venue and attraction from open data: `kind` (eat_drink/visit/sport) and
`type`, names and summaries in both languages, address, `point` and optional `area`
(geography), `community_id` (set by trigger), cuisine, facilities (JSON booleans),
`opening_hours` (OpenStreetMap text, shown as published), FSA hygiene rating and date, and one
reference per source (`fsa_ref`, `datamap_ref`, `osm_ref`, and `listed_ref` for the short
lists checked by hand in `supabase/functions/_shared/sport.ts` and `children.ts`). In `facilities`,
`children` marks a place with something for children to do and `juniors` a club with children's sessions.
Administrators may update only the
wording and the `locked`, `verified_at` and `hidden` flags; hiding needs a reason. Imports go
through `admin_import_places`, which checks for an administrator and calls `app.import_places`, and the public reads through `places_list` and `place_page`.
A claimed business links through `organisation_id`.

### Discovery (original plan)

One **`places`** table for every business, venue and attraction (no duplicate directory
records), with `place_categories` linking it to Eat & Drink, Places to Visit and Business
categories. Columns include names/summaries in both languages, address, `point`
(geography), service area (geography polygon), contact channels, price band,
accessibility/family/dog/dietary facilities (typed booleans + JSON), `last_verified_at`,
`source_record_id`, `claimed_by_organisation_id`, `origin`. `opening_hours` rows per
weekday/season with `verified` flag (open-now shown only when verified). `business_claims`
with evidence, status and reviewer. `events` with recurrence rule, status
(scheduled/cancelled/postponed), moderation state.

### Seasonal themes (built)

`site_themes` (PK `id`, matching `themeIds` in `src/lib/themes.ts`) says when each theme shows: `yearly` with
`start_day`/`end_day` ("MM-DD", null for Easter), or `shown_until` when shown by hand (one at a time, set by
`admin_show_theme`). `only_year` limits the dates to one year: the Mônuts themes are switched on for a single run. `link_url`, on the `monuts` row, is the page the shop opens in both Mônuts scenes. Everyone can read it; only administrators can update it, and changes are audited. The browser
works out today's theme, so no scheduled job is needed. To add a theme: a palette and artwork in `src/app/seasons`,
its id in `themeIds` (in `placeThemeIds` for a town or village), its name in both `themes-*.ts` files, and a row in a migration.

### Founding offer and plan endings (built)

`founding_members` (PK `organisation_id`) records each place given out: who took it, the plan and months at
that time, `started_at` (null until the site has launched and the business is published) and its `subscription_id`. The free plan is an
ordinary `subscriptions` row with `source = 'manual'`, so its `current_period_end` is the end date everywhere.
Before launch that date is null, so the plan works but no time is used. When `launch_state.stage` becomes
`public_live`, `app.founding_launch` starts the full months for every published business and messages its owner and
managers. Each place starts once, even if the site goes back a stage and launches again.
Members of the business and administrators can read a row; it's written only by `founding_join`,
`admin_founding_remove` and triggers. The public sees counts through `founding_offer()` and the badge through
`organisations.founding_business`, which members can't change. Terms are in `site_settings` (`founding.places`,
`founding.months`, `founding.plan`, `plans.reminder_days`) and the `founding.open` flag.

### Classifieds (Phase 4, built)

`module.freebay` and `module.for_sale` open or close each marketplace (`app.market_open(kind)`). While one is closed, its listings are
readable only by the seller, staff and members already in a conversation about them, and triggers refuse new, published or renewed
listings and new conversations. `shop_products(p_limit)` gives the front page the newest products of published businesses whose page
layout is `retail`: only what their own pages show, shops taking turns, nothing out of stock. It ignores the two switches.

| Table | Key / uniqueness | Notes | Access |
| --- | --- | --- | --- |
| `marketplace_listings` | PK `id`; idx (kind, status, published_at), seller, category, locality, price, GIN full-text | `kind` freebay/for_sale; `status` draft → awaiting_approval → published ⇄ reserved → collected/sold, or withdrawn, expired, rejected, removed; Freebay has no price (check); For Sale price in pence with fixed/offers; `business_seller` is the seller's own statement, For Sale only (check); collection locality only; `expires_at`; `moderation_reasons`, `moderation_note`; origin | Public read when live and unexpired; sellers read and edit their own within guarded transitions; buyers keep sight of listings they discussed; staff read all |
| `listing_images` | PK `id`; unique `storage_path`; unique (listing, position) | Path must be in the owner's storage folder; max from `marketplace.max_images` | Read follows the listing; owner writes |
| `favourites` | PK (user, listing) | | Own only |
| `saved_searches` | PK `id` | Filters as JSON; max from settings; alerts off until notifications are approved | Own only |
| `user_blocks` | PK (blocker, blocked) | Stops messages both ways | Own only |
| `conversations` | unique (listing, buyer) | One thread per buyer per listing | The two members; created only by `marketplace_contact_seller` |
| `messages` | PK `id`; idx (conversation, created_at) | 1–2,000 characters; `read_at` | The two members; staff only for reported messages; written only by functions |
| `marketplace_exchanges` | partial unique (listing) where not cancelled | Seller names the receiver; receiver confirms or disputes (with a note); seller can cancel only while unanswered | The two members and staff; written only by functions |

`reports` gained `target_listing_id` and `target_message_id`; `moderation_queue` gained
`listing_id` (one pending item per listing). Member references point at `profiles`, so a
deleted account leaves a "former member" placeholder in the other member's inbox. That holds for conversations about
the other member's listings; a conversation goes with its listing, so ones about the deleted member's own listings go too.

Operations: `marketplace_submit_listing`, `marketplace_renew_listing`,
`marketplace_contact_seller`, `marketplace_send_message`, `marketplace_mark_read`,
`marketplace_record_exchange`, `marketplace_respond_exchange`, `marketplace_cancel_exchange`,
`marketplace_set_block`, `marketplace_member_profile` (public seller facts: member since,
confirmed hand-overs, live listings), `moderation_remove_listing`. Limits come from
`site_settings` (`marketplace.*`, `moderation.policy`). `app.expire_listings()` runs hourly
under pg_cron; visibility already honours `expires_at` without it.

### Commercial (Phase 5)

`subscription_plans` (features and limits) separate from billing identifiers
(`stripe_price_id` per interval); `plan_entitlements`; `subscriptions` written **only**
by the Stripe webhook function; `payments`; `promo_codes`; `placements`,
`advertising_campaigns`, `advertisements`, `ad_events` (impression/click with dedupe hash
and bot flag). A campaign with `automatic` has no end date of its own; `ready_at` marks one saved until
the plan and listing are ready, and `waiting_since` an approved one without a place. Only
`app.run_campaigns` and the campaign functions write those. No commercial table is referenced by review or moderation logic.
`organisations` gained directory fields (slug, category, area served, mainland flag,
paid fields, `directory_status`); `business_images`, `business_services`,
`business_offers`, `business_enquiries`, `business_claims`; `billing_customers` and
`billing_events` (one row per Stripe event). `promo_codes` carries the discount
(percent, plan type, duration, limit, expiry, optional business) and Stripe's coupon and
promotion-code ids; deleting one (`admin_delete_promo_code`) keeps a log entry with its details. Transparency: `charity_years` (one charity per year, public),
`charity_donations` and `offline_revenue` (administrators only); `charity_tally()`
reports them, plus paid invoices in a live database, when `charity.tally_public` is on.
Donations by visitors: `donation_accounts` (each year's charity's Stripe account and the hash of its set-up link) and
`donations` (amount, fee and refunds; no donor details), written only by the Edge Functions. `donation_page()` gives
visitors the open charity and the yearly account. Nothing opens while `module.charity` is off. Donations never enter `payments` or `charity_tally()`.
Outreach: `business_prospects` (administrators only, always genuine records; unique per
source and source id; status `new → contacted → page_created → claimed`, or
`not_interested` / `do_not_contact`). `categories.page_layout` picks each niche's page
layout. `organisations.preview_token_hash` / `preview_expires_at` hold a sample page's
private link; `business_page(slug, preview)` shows a draft page to holders of a valid
link, and approving a claim marks the prospect claimed and ends the link.
`business_services` gained `section` (menu headings) and `image_path` (product photos).
Pages that fit the trade: the `tailored_page` feature (Island Advertiser) opens every `business_services.list` (products,
services, packages, menu, rooms, treatments, activities) and the details that suit each (`features`, `availability`,
`duration_text`, `sleeps`, `dietary`, `featured`), plus `organisations.page_layout` (the owner's own page type; null follows
the category), `page_facts` (which ones each category offers is `categoryOptions` in `src/lib/business/layouts.ts`) and `registrations`. Triggers refuse new extras without the feature but never block clearing one.
Other plans have one list, `app.main_list(app.org_layout(org))`, which must match the first list in
`src/lib/business/layouts.ts`. Only as many items as the plan allows are public (`app.item_within_limit`), and
`business_items_order` saves their order as the caller.
`business_price_tables` holds package tables (packages across, what each includes down), also part of `tailored_page`: up to
6 a page, each `columns` plus `rows` of `{label, strong, cells}`, checked by `app.price_table_ok`. Limits are repeated in `src/lib/business/price-tables.ts`.

### Directory listings from open data

`business_prospects.listing` is each business's place in the queue for the public directory: `ready` (for an
administrator's OK), `held` (`listing_hold` says why: named after a person, may be a home, a trade…), `duplicate`, `listed`,
`left_out` or `removed`. The importer works out `import_hold` (`supabase/functions/_shared/listings.ts`) and
`app.sort_prospects` does the rest after each import, matching the same business across both sources by `name_key` and place.
Decisions are never undone by an import. A listed one is an ordinary `organisations` row with `unclaimed` set, no phone or
email, and no owner; joining it clears the mark, and a business that signs up by itself replaces its unclaimed entry.
`business_submit` always holds such a business for approval (`replaces_listing`), whatever the policy or the member's standing.
`listing_requests` holds visitors' requests to take one down (reason only, nobody's details), written by
`business_listing_request`. The schedule is the private `app.prospect_feed`. Settings: `directory.*`.

### Communities

`communities` (40 community council areas: ONS code, names, council contact details,
simplified boundary and centre), `county_wards`, `community_wards` (with the part of a
split community), `councillors` (administrator-maintained, `checked_at`),
`community_services` (GP surgeries, pharmacies, dentists, police teams, libraries, post
offices, hospitals, bus routes, defibrillators, food banks, advice offices; source, licence,
`checked_at`, `active`; hand-kept rows hold hours, notes and dated notices in `details`),
`help_lines` (helplines for the Local help page, in both languages, with `source_url`,
`checked_at` and a notice that ends on `notice_until`),
`history_entries` (short, sourced history for each community, in both languages) and
`history_links` (history websites and records; no community means the whole island).
`welsh_resources` (courses, videos, podcasts, dictionaries and history links for Learn Welsh, in
both languages; `show_until` hides a dated one after its last day).
`locations.community_id` files each town, village or hamlet (about 165) under its community;
`match_news` is false for names too common to file news by.
`community_page(slug)` gathers the nearest services, overlapping police teams, bus routes,
councillors and published businesses; everything is publicly readable, and only
administrators write.

### Island Updates and What's On

`community_updates` (notices, news and alerts). Feed items carry the source name, the
source reference and a link, and have no body. Statuses are pending_review, published,
rejected and hidden. Items have a priority, a homepage flag and an end time.
`events` (bilingual titles, category, start and end, all-day, recurrence and until date,
venue, community, organiser, ticket link, price or free, access notes, status, moderation
state, featured, source). `feed_sources` (administrators only: URL, format, content,
publish mode, excerpt length, local-only filter, interval, last status and error,
ETag) and `feed_runs` (a log of each run, kept for `feeds.run_log_days`). The private
`app.feed_schedule` holds the pg_cron secret. Public reads go through `updates_list`,
`homepage_alerts`, `events_list` (which expands repeating dates in UK time) and
`event_page`. Members write through `event_save` and `event_withdraw`. The bot writes
through `feeds_due` and `feeds_ingest`, which accept an administrator or the schedule
secret. `moderation_queue` gains `event_id` and `update_id`.

A `feed_sources` row of kind `page` reads an organiser's own web page; `reader` names the parser in
`supabase/functions/_shared/event-pages.ts` (`schema`, `cadw`, `ucheldre`). `permission` is `open`, `needed` or
`granted`: a source that still needs a yes can't be active, and `granted` needs a `permission_note`.
`events.missing_since` is set when a complete read no longer lists an event; after `feeds.event_missing_hours`
it comes down, and it goes back up if it returns. `admin_decide_events` approves or leaves out up to 100
waiting events through `moderation_decide`.

`event_posters` holds one poster per event, added only by administrators through `admin_event_poster_set` with a
`permission_note` saying who agreed. Only administrators can read the table; `events_list` and `event_page` return
the picture's path and credit alone, through `app.event_poster`. Files are in the public `event-posters` bucket as
`<event>/<random>.jpg` plus `<random>-small.jpg` for lists. `admin_event_poster_remove` refuses until both are gone.
If an event is deleted while files remain, its poster row stays with no event so the files can still be removed.

`magazine` (one row), `magazine_editions` and `magazine_stockists` fill The Islander's page. Administrators edit them under
Admin → News and events; visitors read them through `magazine_page()`, which returns null while the `module.islander` flag
is off. Pictures are in the public `magazine-covers` bucket: covers as `<edition>/<random>.jpg`, the main photo as
`page/<random>.jpg`.

Organisers send their own picture through `event_picture_submit`, confirming they have the right to use it.
`event_picture_requests` holds the one picture waiting or turned down per event, with its file in the private
`event-pictures` bucket under the member's own folder. `admin_event_picture_decide` approves it (the page copies the
picture it showed into `event-posters`) or turns it down with a reason. `event_picture_mine`, `event_picture_cancel`
and `event_picture_remove` serve the organiser's form. Waiting pictures count in `admin_dashboard`.

### Jobs

`jobs` holds both kinds of vacancy: `source` is `member` (posted here, with a closing date, at least
one way to apply and a `moderation` state) or `adzuna` (a short extract, a link to Adzuna and
`last_seen_at`). Members read only their own rows; the public reads through `jobs_list` and
`job_page`, which show approved jobs that haven't closed. Members write through `job_save` and
`job_delete`; `moderation_queue.job_id` and `reports.target_job_id` tie jobs to moderation. The
feed writes through `jobs_feed_plan` and `jobs_feed_save`, which accept an administrator or the
schedule secret in the private `app.job_feed`. Only a complete read closes jobs it didn't see, and
Adzuna jobs not seen for `jobs.adzuna_stale_hours` stop showing. Limits, the search area and the
words that need a second look are `jobs.*` in `site_settings`.

### Travel (Phase 7, first part built)

`transport_stops` (NaPTAN: ATCO code, name, indicator, street, landmark, bearing, stop type,
`mode`, `point`, `community_id` set by trigger, `active`). Imported through
`admin_import_stops`; stops a complete import no longer lists are switched off. Public reads
go through `stops_search` and `stop_page`. `rail_stations` (CRS code, names, sort, active) decides
which stations get a departure board. `travel_links` holds official links by category.
`ferry_sailings` holds timetabled Holyhead sailings by operator (direction, times, first and last
date, `checked_on`); times checked more than `travel.ferry_check_days` ago are not shown, and
`transport_operators.status_url` is the operator's own live updates page. Live
boards are not stored: the `rail-board` Edge Function fetches and caches them. Live bus
positions, journey planning and travel alerts by subscription come later.

`place_bookings` holds the website and booking page of Eat & Drink places. The public reads only confirmed
links, through `bookable_places()`. The `check-bookings` Edge Function reads each business's own website weekly
(never the booking services) and reports through `booking_save`; a link needs the place's postcode on the site or
a match made by hand. `mode = 'manual'` is an administrator's choice and is never changed by a check.

`explore_spots` holds the places on Explore Anglesey: area, why to go, entry and parking costs with the official page
and date checked, and `status`. The public reads only approved rows, through `explore_spots_list()`, which leaves out an
amount older than `explore.price_max_days` or past its end date. Administrators approve hidden gems and are reminded of
prices after `explore.recheck_days` through `admin_explore_spots()` and `admin_dashboard()`. Areas are outlines in
`src/lib/explore-areas.json`; photos are matched by slug in `src/lib/content-photos.json`.

### Moderation bot (built)

| Table | Key / uniqueness | Notes | Access |
| --- | --- | --- | --- |
| `moderation_rules` | PK `id`; unique (category, label) | Word rules as regular expressions with innocent exceptions; `block` or `hold`; built-in ones can be switched off, not deleted | Staff read; written by `admin_save_moderation_word`, `admin_set_moderation_rule`, `admin_delete_moderation_rule` |
| `moderation_bot_decisions` | PK `id`; idx (user, hash), (listing, created_at) | Every check by the rules, the AI or a person: outcome, category, words found, reason in both languages, overruling | Staff read; written only by functions |
| `moderation_strikes` | PK `id` | One per breach against the account, with expiry, removal and the member's request for a review | Staff read; members see their own through `my_moderation` |
| `moderation_ai_jobs`, `moderation_ai_usage` | PK listing / month | Listings waiting for the AI check; checks and tokens used each month | Service role and functions |

Listings, events and reviews pass through `app.bot_review` as they are sent in. `app.sync_strike_status` sets and lifts
`approval_required` and `banned` as strikes come and go, but never overrides a status set by a person
(`user_moderation_settings.set_by_bot`). Settings: `moderation.bot.*`, `moderation.ai.*`. With the AI check on, pg_cron and
pg_net call the `moderate-content` Edge Function. Private messages aren't checked.

### Feedback (built)

`feedback` holds messages from the public feedback page. They arrive only through the `feedback` Edge Function, which asks
Cloudflare Turnstile whether a person sent each one, then calls `feedback_submit_internal`. Administrators read, mark and
delete them; `ip_hash` isn't readable. There is no audit trigger, so no copy outlives a deleted message. `app.clear_feedback`
removes the address hash after two days and the message after 12 months. `feedback_outcomes` is the public "You said, we did"
list, written by administrators and audited; Welsh is optional. Settings: `feedback.max_per_hour`, `feedback.max_per_day`.

### Email alerts (built)

`moderation_alerts` holds one row per report, held post or feedback message: urgent or not, tries, and when its email went. Administrators can
read it; triggers on `reports` and `moderation_queue` write it, and a failure there never stops a report. pg_net calls the
`moderation-alerts` Edge Function at once and pg_cron every five minutes. `moderation_alerts_claim` decides what goes, to
whom and how often (feedback at most once an hour, after everything else); `moderation_alerts_result` records the outcome. The address and last error are in `app.alert_state`.
Settings: `alerts.*`. Sent rows go after 90 days.

### Community radio (built)

`radio_station` (one row, administrators only) holds the AzuraCast public page address and licence numbers.
`radio_tracks` holds the music people send, with the exact permission they agreed to. Tracks change only through
`radio_submit`, `radio_withdraw`, `admin_radio_decide` and `admin_radio_on_station`. Music by PRS or PPL members can't be
approved without the matching licence number. `on_station` is set by hand; a track that is on the station
without permission heads the administrator's list. Files live in the private `radio` bucket. Flag: `module.radio`.

### Reputation (Phase 8, built)

`reviews` (`target` place / organisation / operator / member; exactly one of `place_id`,
`organisation_id`, `operator_id`, `exchange_id`; `subject_id` for member reviews; `criteria_set`,
`rating` 1-5, `scores` JSON, title, body, `experience_date`, `route`, `status` awaiting_other /
held / published / removed, `flags`, `visible_at`). One review per author per target (unique
partial indexes). Public columns exclude the author, flags and moderator notes; pages read
`reviews_list` and `review_summary` (null average when there are none). `review_criteria`
(configurable points per set), `review_responses` (one public reply per review),
`transport_operators` (its `noc` column matches live bus data to an operator). Writes go through `review_submit`, `review_respond` and `review_report`.
Staff use `moderation_decide`, `moderation_set_review`, `moderation_hide_response` and `admin_reviews`.
`top_rated_places` ranks by a Bayesian average above `reviews.min_sample`.

### Puffin Card: residents (built)

| Table | Key / uniqueness | Notes | Access |
| --- | --- | --- | --- |
| `resident_applications` | PK `id`; partial unique (user) while `awaiting_proof` | Proof by posted code (`code_hash`, limited tries, expiry) or in person; fee fixed when applying; address lines wiped on every decision (check constraint), postcode kept for renewals | Applicant and admins read (never the code columns); written only by functions |
| `pass_business_interest` | PK `organisation_id` | A business's interest in the card, with an optional offer idea; new interest only while `module.puffin_card` is on (coming soon counts); deleted on withdrawal | Business's team and admins read; written only by `pass_interest_set` (owner, manager) and `admin_pass_interest_contacted` |
| `pass_options`, `pass_orders`, `passes` | `kind` visitor / resident | A resident order starts unpaid if there is a fee, otherwise the card is issued at once; `plastic = false` never enters the print queue; `user_id` is null only for residents added by an admin | Unchanged |

Settings: `pass.resident_*`. Flags: `pass.business_interest` (inviting businesses to register interest), `pass.resident_card` (applications), `pass.visitor_card`, `module.puffin_card` for the whole section, and `module.puffin_coming_soon` to show it as coming soon (`app.puffin_card_on()` is true only when the section is on and not coming soon).

### Deleting a member (built)

Admin → Members → Delete this member. `admin_member_deletion` lists what would go and any reason to refuse
(`app.member_deletion_blocks`: your own account, the main administrator, staff, the only owner of a shared business, a running
Stripe plan, a paid card order, an open report). The page removes the uploaded files through Supabase Storage, then calls
`admin_delete_member`, which refuses while any file is left. It is immediate, with no recovery period.

- Goes: the account and profile, listings, events, jobs, reviews they wrote, messages and enquiries they sent, conversations with the
  team, notifications, strikes, approval and welcome records, unpaid cards, reports already dealt with, and businesses with nobody else on the team.
- Stays: other members' messages, `payments`, `moderation_actions`, `audit_logs` (the entry for the deletion has no name or email), and radio
  tracks as withdrawn, for the permission record. A business from open data returns to the "ready" list for an administrator to decide.
- Separate, not removed: interest registrations and feedback, which are held by email address and not linked to an account.
- Someone who signs up again is a new member: held for approval and welcomed like anyone else.

A new table that holds something a member wrote needs `on delete cascade`, or a line in `admin_delete_member`. A new place for uploads needs adding to `app.member_files`.

### Removing a business (built)

The owner removes one from its Details page, an administrator from Admin → Businesses and adverts → Suspend, merge or remove.
`business_removal` lists its pictures and any reason to refuse (`app.business_removal_blocks`: an entry from open data, a running Stripe
plan, an open report; and for its owner only, a suspension). Once confirmed, `business_removal_start` unlocks its advert pictures for that
owner for an hour (`app.business_removals`), the page removes the pictures through Supabase Storage, then calls `business_remove`, which refuses while any are left. It is immediate, with no recovery.

- Goes: everything with `on delete cascade` from `organisations`, including its founding place and its place on its team's accounts, notifications about it, and duplicates merged into it.
- Stays: `payments`, and the `audit_logs` entry, without its name. An open data entry it came from or replaced is sorted again, normally back to "ready".

### Visitor statistics (built)

`record_visit` is called by every page (`VisitCounter`) as it opens and every 45 seconds while it is on screen. `app.visits_now`
holds a hash of the visit's random token while it lasts (`leave_visit` removes it as the page closes); `app.visit_hours` and `app.visit_breakdown` hold only totals.
The country is the two-letter code Cloudflare adds to each request (`my_country`); towns are never worked out.
Visits by staff, robots and people who ask not to be counted are left out. `admin_visitor_statistics` feeds Admin → Visitors
and answers only the account in `app.main_admin`: the first administrator the site had. To hand that over, change the row in the
Supabase SQL editor: `update app.main_admin set user_id = '…' where id;`

### Clicks to businesses (built)

`record_link_click` counts someone following a business's website link, or a place's website or booking link (`countedLink` in
`src/components/visits/link-click.ts`: use it on any new link to a business's own site). A trigger on `ad_events` adds advert clicks that leave the site.
`app.link_clicks` holds daily totals with the type at the time, which stays when the business goes; `app.link_clicks_recent` holds a hash for up to an
hour so that a repeat isn't counted. A place claimed by a business counts for the business. Staff, robots and people who opted out aren't counted.
`admin_link_clicks` feeds Admin → Visitors → Clicks to businesses, for the main administrator only.

## Retention

| Data | Retention |
| --- | --- |
| Vehicle positions | 24 hours |
| Messages | Life of the conversation; the ones a member sent are deleted with their account (the other member keeps their own, with a "former member" placeholder, unless the listing was the deleted member's) |
| Resident card applications | Address lines until decided; unfinished applications closed and wiped by "Clear old addresses" 90 days after the code expires |
| Bot decisions that found nothing | 90 days |
| Audit logs | 6 years, append-only |
| Interest registrations | Until unsubscribe + deletion request, or 12 months after launch without activation |
| Visits | Token hash until 30 minutes after the visit; totals 2 years |
| Ad events | Raw 13 months, then aggregated |
| Deleted accounts | Deleted at once by an administrator, with no recovery period; see "Deleting a member" for what stays |
