# Môn Connect

A bilingual (English/Welsh), mobile-first community information and classifieds
platform for the Isle of Anglesey: travel, places to eat and visit, what's on, Freebay,
For Sale and a local business directory. *Môn Connect is a working name.*

**Status:** Phases 0 and 1 complete (foundation). See [ROADMAP.md](ROADMAP.md).

| Document | Contents |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Hosting (IONOS + Supabase), environments, routes, integrations, test strategy |
| [DATABASE.md](DATABASE.md) | ERD, tables, keys, access policies, retention |
| [SECURITY.md](SECURITY.md) | Security model and pre-launch requirements |
| [ROADMAP.md](ROADMAP.md) | Phases and acceptance-test coverage |
| [CHANGELOG.md](CHANGELOG.md) | Release notes |

## Run locally

Requirements: Node 22+. For database tests, PostgreSQL 16 with PostGIS.

```bash
npm install
cp .env.example .env.local     # leave Supabase values empty to run without a backend
npm run dev                    # http://localhost:3000
npm run check                  # lint, type check, unit tests, static build
DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

Without Supabase settings the site runs and shows honest "not connected" states.

## Set up Supabase (one project per environment)

1. Create two projects at supabase.com in the London region: `mon-connect-demo` and,
   later, `mon-connect-live`.
2. Apply the schema: `supabase link --project-ref <ref>` then `supabase db push`
   (or paste `supabase/migrations/*.sql` into the SQL editor in order).
3. Load reference data: run `supabase/seed/reference.sql`.
4. Set the environment **once**:
   `insert into launch_state (environment, stage) values ('demo', 'demo');`
   (use `('live', 'private_beta')` for the live project).
5. Auth settings: enable email confirmations, set Site URL to your domain, add
   `https://<domain>/en/account/` and `/cy/account/` as redirect URLs, configure SMTP
   (e.g. Resend), and enable CAPTCHA before opening sign-ups.
   The marketplace migration creates the public `listing-images` storage bucket (JPEG,
   PNG, WebP up to 5 MB) and its upload policies. Enable `pg_cron` for hourly listing
   expiry and the nightly demo reset.
6. Make yourself an admin after signing up:
   `insert into user_roles (user_id, role) values ('<your auth user id>', 'admin');`

## Interest sign-ups (Edge Function)

The register-interest form posts to the `interest` Edge Function, which stores the
sign-up and emails a confirmation link. Without an email provider it stores nothing and
the form says sign-ups open soon.

```bash
supabase functions deploy interest --no-verify-jwt
supabase secrets set SITE_URL=https://demo.example.co.uk \
  ALLOWED_ORIGINS=https://demo.example.co.uk \
  RESEND_API_KEY=re_... EMAIL_FROM="Môn Connect <hello@your-domain>" \
  IP_HASH_SALT=$(openssl rand -hex 32)
```

## Demonstration data (demo project only)

Run `supabase/seed/demo.sql` in the **demo** project to load fictional, Demo-labelled
members, businesses, Freebay and For Sale listings, conversations, hand-overs, reports
and queue items. It refuses to run in a live database.
Admins can reset it from Admin → Launch; with `pg_cron` enabled (Database → Extensions),
it also resets nightly at 03:00. Genuine interest sign-ups and staff accounts are kept.

## Marketplace settings

Limits live in `site_settings` and can be changed in Admin → Settings without a deploy:
`marketplace.max_images`, `marketplace.default_expiry_days`, `marketplace.max_active_listings`,
`marketplace.max_new_listings_per_day`, `marketplace.max_saved_searches`,
`marketplace.max_messages_per_hour`, `marketplace.max_new_conversations_per_day`,
`marketplace.max_identical_messages`, `marketplace.flagged_terms` (words that send a listing
to a moderator) and `moderation.policy` (approval for everything, or per content kind).
Categories can be made to need approval or be prohibited in Admin → Settings.

## Deploy to IONOS

The build is plain static files in `out/` (including `.htaccess`).

```bash
NEXT_PUBLIC_APP_ENVIRONMENT=demo \
NEXT_PUBLIC_SITE_URL=https://demo.example.co.uk \
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key> \
npm run build
```

Then either:

- **IONOS Deploy Now:** connect this GitHub repository, choose "static site", build
  command `npm run build`, output folder `out`, and add the four `NEXT_PUBLIC_*` values
  as repository secrets/variables. Deploy Now builds and publishes on every push.
- **IONOS web hosting (SFTP):** upload the contents of `out/` to the web root of your
  domain or subdomain. Make sure hidden files (`.htaccess`) are included.

Use a separate subdomain and Supabase project for the demo (e.g. `demo.` or `preview.`)
so it can never be mistaken for, or mixed with, the live service.

## Data licences

- **Photographs** (`public/images/places/`) are from Wikimedia Commons under Creative
  Commons BY or BY-SA licences. Each page shows the photographer, licence and a link to
  the source; the full list is in `src/lib/photos.ts`. Replace them with your own
  photography at any time by swapping the files and updating that list.
- **Logo outline** is simplified from the ONS local authority boundary for the Isle of
  Anglesey (W06000001): contains OS data © Crown copyright and database right, Open
  Government Licence v3.0.

Reference localities and categories are written for this project. External sources
(OpenStreetMap, NaPTAN, National Rail, TrawsCymru and others) will each be documented
with licence and attribution as their adapters are added.
