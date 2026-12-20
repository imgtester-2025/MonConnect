# Roadmap

Phases follow spec §13. Each phase ends with tests passing and a report of changes,
results, open dependencies and next steps. Production billing, real notifications and
launch need explicit approval from the project owner.

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Requirements, feasibility, architecture, ERD, route map, test strategy | **Done** (ARCHITECTURE.md, DATABASE.md, SECURITY.md) |
| 1 | Repository, schema/migrations, auth and permissions, bilingual framework, responsive shell, environment separation | **Done** |
| 2 | Admin centre, roles/categories/settings, moderation queue, audit views, launch-state controls, admin MFA | **Done** (needs a Supabase project to try end to end) |
| 3 | Demo environment, labelled sample data, genuine interest registry with email verification, invitations, reset/isolation tests | **Done** except beta invitation emails (with Phase 9 private beta); needs Supabase + email provider to try end to end |
| 4 | Freebay, For Sale, messaging, reporting, exchange confirmation, member dashboard | **Done** (tried end to end against a local database; photo upload needs a Supabase project to try) |
| 5 | Business registration and claims, directory, plans, Stripe in test mode, ad inventory and campaigns | Next |
| 6 | Eat & Drink, Places, What's On, Island Updates, maps, data import staging | |
| 7 | Travel: timetables, station boards, feed adapters, live data where licensed, stale/fallback tests | |
| 8 | Ratings and review eligibility, moderation, summaries, confidence-aware ranking | |
| 9 | Private beta, Welsh review, accessibility, SEO, PWA, performance and security review | |
| 10 | Soft launch, consented migration, rollback verification, production release | |

## Acceptance tests (spec §13.1) — coverage

| Requirement | Covered by | Status |
| --- | --- | --- |
| Guests cannot publish or message | `permissions.test.ts`; DB: guests can't create organisations, listings or messages | Done for current modules |
| Restricted accounts enter approval; suspended can't post; moderation audited | `publication-policy.test.ts`; DB tests for listing queueing, trusted-member flags, suspended posting, re-approval after edits and audited decisions | Done for accounts and listings; events, businesses, ads, reviews in their phases |
| Freebay free; no double claim; one review per party | DB: Freebay price check, one live exchange per listing, dispute and cancel rules; `marketplace.test.ts` | Done for Phase 4; one review per party in Phase 8 |
| Claims can't be spoofed; webhooks update entitlements idempotently | DB: admin-only claim decisions, `billing_record_event` idempotency and stale-event checks; `billing.test.ts` | Done for Phase 5 (Stripe test mode) |
| Ads schedule, pause, labelled sponsored; no effect on rankings | DB: campaign review, capacity and serving rules; directory sorted by name; `business.test.ts` | Done for Phase 5; reviews in Phase 8 |
| Imports deduplicate; missing feeds show unavailable; stale transport not shown as live | Homepage unavailable states | Phase 6, 7 |
| Demo records can't enter live; genuine registrations intact | DB: live rejects demo rows; demo stage locked; seed/reset refuse live; reset keeps sign-ups and staff | Done for current data; live migration in Phase 10 |
| Mobile/desktop, keyboard, Welsh/English, search, empty/error states | i18n tests; manual checks | Ongoing; Playwright from Phase 3 |

## Known follow-ups

- Welsh wording needs review by a fluent speaker.
- Database error messages (for example rate limits) are shown in English only; translate them by code in Phase 9.
- Saved-search alerts and email notifications for messages stay off until real notifications are approved; in-app notifications are recorded now.
- Uploaded photos are checked for type and size but not yet re-encoded (EXIF location data is not stripped yet). Add an Edge Function to re-encode before public beta.
- Featured listings and paid boosts arrive with plans in Phase 5, labelled sponsored.
- Locality coordinates are approximate; verify against OS/NaPTAN.
- Licensed photography of Anglesey needs supplying for the homepage and modules.
- Supabase projects (demo, live) and the IONOS hosting package need creating by the owner.
