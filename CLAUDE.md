# Working on Hello Anglesey

Read ARCHITECTURE.md, DATABASE.md and SECURITY.md before changing anything structural.
The build specification (v1.0, Dec 2026) is the source of requirements.

## Rules

- The site is a **static export** on shared web hosting (helloanglesey.co.uk). No API routes, server actions,
  middleware or per-request server rendering. Server-side work goes in Supabase Edge
  Functions; enforcement goes in row-level security.
- Every table gets RLS and a DB test in `scripts/db-test.mjs` for its key policies.
- Never present placeholder functionality as working. Use `ComingSoon` or an explicit
  unavailable state. Never invent data, counts, reviews, opening times or live positions.
- Demo content must be labelled Demo, use fictional names, and be registered in
  `demo_data_registry`. It must never reach a live database.
- Every user-facing string goes in both `src/lib/i18n/en.ts` and `cy.ts`.
- No commercial or moderation configuration hardcoded: read it from `site_settings`,
  `feature_flags`, `categories` or plan tables.
- No secrets in the repository or `NEXT_PUBLIC_*` variables.
- Production billing, real notifications and launch-stage changes need the owner's explicit approval.

## Commands

- `npm run dev` — local site (set `.env.local` from `.env.example`)
- `npm run check` — lint, type check, unit tests, build
- `npm run test:db` — database tests (needs PostgreSQL 16 + PostGIS; set `DATABASE_ADMIN_URL`)
- `npm run test:width` — every page fits a phone screen (build first with the stub Supabase settings at the top of `scripts/width-check.mjs`)
