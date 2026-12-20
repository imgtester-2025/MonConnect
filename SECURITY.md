# Security model

## Principles

- **The database is the enforcement point.** The static site talks to Supabase with the
  visitor's own token; row-level security decides every read and write. The UI's
  capability checks (`src/lib/auth/permissions.ts`) only decide what to display.
- **No secrets in the browser or the repository.** The static build contains only the
  Supabase URL and anon key (public by design). Service-role, Stripe, email and feed
  credentials live in Supabase Edge Function secrets.
- **Least privilege.** Roles are granted only by administrators, and every grant is audited.
  A paid plan never grants moderation rights or changes ratings.
- **Append-only audit trail.** `audit_logs` rejects updates, deletes and truncation.

## Implemented in Phase 1

| Control | Where |
| --- | --- |
| RLS on every table | Foundation migration |
| No self-granted roles (sign-up metadata ignored for roles) | `app.handle_new_user`, `user_roles` policies, DB test |
| Suspended/banned members blocked from creating organisations | `organisations_insert` policy, DB test |
| Moderation status changes staff-only and audited | `user_moderation_settings` policies + audit trigger |
| Demo records rejected by live databases | `app.guard_record_origin`, DB test |
| Interest registry unreadable by the public | Grants + RLS, DB test |
| Magic links never create accounts; uniform responses avoid account probing | `sign-in-form.tsx` |
| HTTPS, HSTS, CSP, frame denial, nosniff | `public/.htaccess` |
| Service worker never caches account pages or API responses | `public/sw.js` |
| Demo site `noindex` | `robots.ts`, layout metadata |
| Staff privileges require two-factor sign-in (AAL2) for both moderators and admins | `app.is_staff()`, `app.is_admin()`, DB tests |
| Moderators cannot ban, trust, restrict staff or change their own status | `moderation_set_member_status`, policy, DB tests |
| Role, launch-stage and maintenance changes need a reason; stage changes need typed confirmation | `admin_*` functions, DB tests |
| Moderation decisions logged append-only with reasons | `moderation_actions`, DB tests |
| Member emails visible to administrators only | `admin_search_members`, DB test |
| Interest sign-ups: tokens stored only as SHA-256 hashes, 48-hour expiry, single use | `register_interest_internal`, `verify_interest`, DB tests |
| Sign-up rate limits per hashed IP and per email; honeypot field; uniform responses | Edge Function, DB tests, unit tests |
| Demo seed/reset refuse to run on live; reset keeps genuine sign-ups and staff | `app.seed_demo_data`, `app.reset_demo_data`, DB tests |

## Required before public launch (tracked in ROADMAP.md)

- Rate limiting and bot protection on sign-up, messaging and posting (Supabase Auth
  CAPTCHA + per-user triggers) — Phases 3–4.
- Image upload validation, re-encoding and private buckets with signed URLs — Phase 4.
- Stripe webhook signature verification and idempotency keys — Phase 5.
- Backup/restore test, incident response playbook, UK GDPR review, CMA review-platform
  guidance review — Phase 9.

## Reporting a vulnerability

Contact the project owner privately. Do not open a public issue.
