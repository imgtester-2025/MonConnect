# Changelog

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
