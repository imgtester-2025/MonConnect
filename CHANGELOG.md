# Changelog

## 0.4.0 — 2026-12-20 — Phase 3: demo environment and interest registry

### Added
- Register-interest form (English and Welsh) with area, interests, early-access and update preferences, privacy notice and bot honeypot.
- `interest` Edge Function: validates, rate-limits and stores sign-ups, then emails a confirmation link via Resend. Stores nothing if email isn't configured.
- Email confirmation page, plus a page to unsubscribe or delete your details from the link in every email.
- Fictional, Demo-labelled sample members, businesses, reports and a queue item for the demo project, recorded in the demo registry.
- Demo reset (admin control and nightly job) that keeps genuine sign-ups and staff accounts.
- Admin interest summary (confirmed counts by area and interest) and Demo badges in the member list.
- 9 database tests and 5 unit tests.

## 0.3.0 — 2026-12-20 — Phase 2: admin and moderation centre

### Added
- Admin centre at `/{locale}/admin/` (English and Welsh): dashboard, members, moderation, settings, launch and audit log.
- Two-factor sign-in (authenticator app) required for all staff; enrolment and verification built in.
- Dashboard of real database counts; interest-registry numbers shown to administrators only.
- Member search, posting-status changes with reason and optional expiry, and role management (administrators).
- Reports (members can report members and organisations) and an approval queue with approve, reject and request-changes decisions.
- Feature switches, category controls (active, needs approval, prohibited), site settings and wording overrides with a fluent-speaker review flag.
- Launch controls: stage change with typed confirmation and reason, maintenance mode, readiness checklist from the spec.
- Audit log viewer showing who changed what, when and why.
- 16 database security tests and 6 unit tests.

## 0.2.0 — 2026-12-20 — Photography and logo

### Added
- Logo in the shape of Anglesey and Holy Island (from the official ONS boundary), used in the header, favicon and app icon.
- Full-width photographs of Anglesey places as page backgrounds: South Stack, Beaumaris, the Menai Suspension Bridge, Cemaes, Rhosneigr, Holyhead Breakwater, Benllech and the coast path near Aberffraw.
- Photo tiles for each section on the homepage.
- Photographer, licence and source credit on every photo, in English and Welsh.

## 0.1.0 — 2026-12-20 — Phases 0 and 1

### Added
- Architecture, database design with ERD, security model, roadmap and test strategy.
- Static-export Next.js 15 site for IONOS hosting with Supabase backend.
- English and Welsh interface with locale-prefixed routes, language switcher and browser language detection.
- Responsive header with persistent search, primary navigation, account, post listing and advertise actions.
- Persistent demonstration banner and "about this demonstration" page.
- Homepage with honest unavailable/empty states (no invented data).
- Island-wide place search across English, Welsh and alias spellings.
- Supabase Auth sign-in (password and magic link), sign-up (disabled in demo), account overview.
- Foundation schema: profiles, roles, organisations, moderation settings, consents, locations, categories, settings, feature flags, translations, launch state, append-only audit log, interest registry, beta invitations, demo registry.
- Row-level security on every table; demo/live isolation enforced in the database.
- PWA manifest, offline fallback, Apache security headers.
- 21 unit tests and 16 database security tests; CI workflow.
