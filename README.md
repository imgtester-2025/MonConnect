# Hello Anglesey

A bilingual (English/Welsh), mobile-first community information and classifieds
platform for the Isle of Anglesey: travel, places to eat and visit, what's on, Freebay,
For Sale and a local business directory. Called *Helo Môn* in Welsh. The names are set in `src/lib/i18n/config.ts`.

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

The demo project (`iwbeckdusfrqiovrnimg`) is linked to this repository through the
Supabase GitHub integration, configured in `supabase/config.toml`.

1. **Migrations deploy themselves.** Merging to `main` applies new files in
   `supabase/migrations/`, including reference data (localities, categories, plans,
   placements, settings) and a `launch_state` row that starts the project before
   launch. Edge Functions listed in `config.toml` deploy in the same step.
   Without the integration: `supabase link --project-ref <ref>` then `supabase db push`.
2. **Auth settings** (dashboard; not pushed by the integration): enable email
   confirmations, set Site URL to your domain, add `https://<domain>/en/account/` and
   `/cy/account/` as redirect URLs, configure SMTP (e.g. Resend), and enable CAPTCHA
   before opening sign-ups.
3. **Extensions:** enable `pg_cron` (Database → Extensions) for hourly listing expiry.
4. **Make yourself an admin** after signing up, in the SQL editor:
   `insert into user_roles (user_id, role) values ('<your auth user id>', 'admin');`
   Staff tools also need two-factor sign-in.
5. **Site build settings** (IONOS): `NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co`
   and `NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>`. Never put the service role key in the site.

The site starts in demo. Admin → Launch → **Switch to live** opens member sign-up at once; search
engines are let in by the next deploy (every morning, or run the workflow by hand). Live databases refuse demo content.

## Interest sign-ups (Edge Function)

The register-interest form posts to the `interest` Edge Function, which stores the
sign-up and emails a confirmation link. Without an email provider it stores nothing and
the form says sign-ups open soon.

```bash
supabase functions deploy interest --no-verify-jwt
supabase secrets set SITE_URL=https://demo.example.co.uk \
  ALLOWED_ORIGINS=https://demo.example.co.uk \
  RESEND_API_KEY=re_... EMAIL_FROM="Hello Anglesey <hello@your-domain>" \
  IP_HASH_SALT=$(openssl rand -hex 32)
```

## Sample data (local development and preview branches only)

The hosted site carries no demo content: `20261222000100_remove_demo_content.sql` deleted it, removed
the nightly reset and the admin button, and made new records `genuine` by default. Nothing on the
site can load it again. For local work, `supabase/seed/demo.sql` loads fictional, Demo-labelled
records and `select app.remove_demo_data();` clears them. Seeding refuses to run in a live database.

## Marketplace settings

Limits live in `site_settings` and can be changed in Admin → Settings without a deploy:
`marketplace.max_images`, `marketplace.default_expiry_days`, `marketplace.max_active_listings`,
`marketplace.max_new_listings_per_day`, `marketplace.max_saved_searches`,
`marketplace.max_messages_per_hour`, `marketplace.max_new_conversations_per_day`,
`marketplace.max_identical_messages`, `marketplace.flagged_terms` (words that send a listing
to a moderator) and `moderation.policy` (approval for everything, or per content kind).
Categories can be made to need approval or be prohibited in Admin → Settings.

## Moderation bot

The word rules work as soon as the migrations are deployed, and are on by default. Admin → Moderation bot switches between
On, Suggest only and Off, and holds the strike numbers, the word list, the log and members' review requests. If you change
the strike numbers, change the terms (`src/lib/i18n/legal-en.ts` and `legal-cy.ts`) too.

The optional AI check of listings' photos and wording costs money for each listing. To use it:

1. Create a key at [platform.claude.com](https://platform.claude.com) and set a spending limit there.
2. Add it as the Supabase secret `ANTHROPIC_API_KEY`. Turn on the `pg_cron` and `pg_net` extensions if they are off.
3. In Admin → Moderation bot, choose the AI and the monthly limit, then turn the check on.

## Email alerts for reports

An email goes to the main administrator as soon as something is reported or the automatic checks hold a member's post.
Serious ones say URGENT. It needs `RESEND_API_KEY`, `EMAIL_FROM` and `SITE_URL` as Supabase secrets, the same three the
interest form uses, and `pg_cron` and `pg_net`. Until they are set, alerts wait, and the first email covers what is still open.

Alerts start by themselves where the news feeds already run on a schedule; otherwise turn them on in Admin → Settings →
Email alerts. That page also changes the address, sends a test and shows the last problem. Which reasons are urgent and the
hourly limits are in Site settings (`alerts.*`).

## Deploy to IONOS

The build is plain static files in `out/` (including `.htaccess`).

```bash
NEXT_PUBLIC_SEARCH_ENGINES=off \
NEXT_PUBLIC_SITE_URL=https://demo.example.co.uk \
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key> \
npm run build
```

Then either:

- **Automatic upload to IONOS shared hosting (recommended):** `.github/workflows/deploy-demo.yml`
  builds the demo and uploads `out/` over SFTP after every merge to `main`. Add the secrets
  `IONOS_SFTP_HOST`, `IONOS_SFTP_USER` and `IONOS_SFTP_PASSWORD`, and the variables `DEMO_SITE_URL`,
  `IONOS_SFTP_DIR` (the subdomain's own folder), `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Until
  they exist the workflow skips itself. Run it by hand from the Actions tab at any time.
- **Subfolders work:** set `NEXT_PUBLIC_SITE_URL` (or `DEMO_SITE_URL`) to e.g.
  `https://example.co.uk/monconnect`. The build then serves every page and file from `/monconnect/`,
  and `scripts/postbuild.mjs` points the 404 page there and drops `includeSubDomains` from HSTS so the
  rest of that domain is untouched. Upload `out/` into that folder.
- **IONOS Deploy Now:** connect this GitHub repository, choose "static site", build
  command `npm run build`, output folder `out`, and add the four `NEXT_PUBLIC_*` values
  as repository secrets/variables. Deploy Now builds and publishes on every push.
- **IONOS web hosting (SFTP):** upload the contents of `out/` to the web root of your
  domain or subdomain. Make sure hidden files (`.htaccess`) are included.

### Move to another host

For a host that takes SFTP with a key (cPanel hosts such as Unlimited Web Hosting or Krystal):

1. In cPanel → SSH Access → Manage SSH Keys, generate a key, then **Authorize** it. View the private key and
   copy all of it.
2. In GitHub, add the secrets `LIVE_SFTP_HOST`, `LIVE_SFTP_USER`, `LIVE_SFTP_KEY` (the private key) and, if the
   key has one, `LIVE_SFTP_KEY_PASSPHRASE`. Add the variables `LIVE_SFTP_DIR` (usually `public_html`) and
   `LIVE_SFTP_PORT` (Unlimited Web Hosting uses 9284).
3. In Supabase, add the new address to `ALLOWED_ORIGINS`, keeping the old one, and to the Auth redirect URLs.
4. Check that the host's SSL certificate for the address is working.
5. Set the variable `LIVE_SITE_URL` (e.g. `https://example.co.uk`). This is the switch: the next run uploads to
   the new host. Clear it to go back. Then run the workflow from the Actions tab.
6. When the new address works, set `IONOS_OLD_SFTP_DIR` to the old folder so its visitors are sent on, update the
   Supabase Auth Site URL and the `SITE_URL` secret, and change who hosts the website in the privacy notice
   (`legal-en.ts` and `legal-cy.ts`).

Use a separate subdomain and Supabase project for the demo (e.g. `demo.` or `preview.`)
so it can never be mistaken for, or mixed with, the live service.

## Launch checklist

1. **Address:** point the domain at its own folder, then set `DEMO_SITE_URL` and `IONOS_SFTP_DIR`. Set
   `IONOS_OLD_SFTP_DIR` to the old folder to send its visitors on. `www.` goes to the bare name.
   For a different host, follow "Move to another host" instead.
2. **Supabase secrets:** `SITE_URL`, `ALLOWED_ORIGINS`, `RESEND_API_KEY`, `EMAIL_FROM`, `IP_HASH_SALT` and the Stripe pair.
3. **Supabase Auth:** Site URL, redirect URLs, Resend as the SMTP sender (the built-in sender reaches only the
   project's own team) and a higher hourly email limit.
4. **Bot check** (needed for the feedback form): make a Cloudflare Turnstile widget for the site's address. Add its secret
   key as the Edge Function secret `TURNSTILE_SECRET_KEY`. Set the `TURNSTILE_SITE_KEY` variable and deploy. Once the check
   shows on the sign-in page, switch on CAPTCHA protection in Supabase Auth with the same secret, which covers joining
   and signing in. The other way round locks everyone out of signing in.
   To let members approve themselves with an emailed code: Supabase → Authentication → Emails → Confirm sign up, replace the
   message with `supabase/templates/confirm-signup.html`, then switch on Admin → Settings → Approval by emailed code.
   Codes for listings are sent by the `listing-code` function with the secrets in step 2.
5. **Admin → Settings → Who runs the site:** name, address and email.
6. **Admin → Launch → Open by invitation:** businesses join first, each with a link made on the same page. Finish
   steps 2 and 3 first, because new members confirm their email address.
7. **Admin → Launch → Launch to everyone** on launch day. This also starts every approved founding business's free months.

## Bus timetables and live buses

- **Routes and timetables** are static files in `public/data/bus/`, built by `npm run bus-routes` from the
  Bus Open Data Service's GTFS file for Wales. No key is needed. The demo deploy workflow refreshes them on
  every run and every morning, because Arriva publishes only a week or two ahead; the committed copy is the
  fallback. Dates past an operator's published times say so rather than showing no buses. GitHub pauses
  scheduled runs in a public repository after 60 days without activity: re-enable them in the Actions tab.
- **Live positions** come from the `bus-positions` Edge Function, which needs the `BODS_API_KEY` secret in Supabase.
  The stop shown for each bus is the closest one on its route to the position it reported ("At" within 40 m, otherwise
  "Near"), from `live-stops.json`, which `npm run bus-routes` also builds.

## Data licences

- **Bus routes and timetables** come from the Bus Open Data Service (Open Government Licence).

- **Photographs** (`public/images/places/`) are from Wikimedia Commons under Creative
  Commons BY or BY-SA licences. Each page shows the photographer, licence and a link to
  the source; the full list is in `src/lib/photos.ts`. Replace them with your own
  photography at any time by swapping the files and updating that list.
- **Pictures for shared links** (`public/images/share/`) are what Facebook and WhatsApp show with a link: one per main
  page and language, drawn from the titles and photographs in `src/lib/share.ts`. After changing either, run
  `npm run build && npm run share-pictures`; a unit test says when they are out of date.
- **Logo outline** is simplified from the ONS local authority boundary for the Isle of
  Anglesey (W06000001): contains OS data © Crown copyright and database right, Open
  Government Licence v3.0.

- **Business prospects** (admin only) come from OpenStreetMap (© OpenStreetMap
  contributors, ODbL) and the Food Standards Agency ratings API (Open Government
  Licence). Each row keeps its source and licence.

- **Communities**: boundaries from DataMapWales "Community and Town Councils" (contains OS
  data © Crown copyright and database right, OGL v3.0); wards from S.I. 2021/1112 (OGL);
  village names from the Welsh Government's Standard Welsh Place-names and RCAHMW's List of
  Historic Place Names in Wales, both on DataMapWales (OGL v3.0);
  GP surgeries from DataMapWales (OGL); police teams from police.uk (OGL); other services
  and bus routes from OpenStreetMap (ODbL). Pages show the source on every item.

- **Island Updates**: headlines and short summaries from each publisher's RSS feed, with a
  link to the full article and the source named on every item. Met Office warnings
  are from the Met Office RSS feed.

- **Eat & Drink, Places to Visit and Sport & Leisure**: food hygiene ratings from the Food Standards Agency
  ratings API (OGL v3.0); Cadw guardianship monuments, bathing waters, coastal awards,
  nature reserves and country parks from DataMapWales (OGL v3.0, contains Natural
  Resources Wales and Cadw data); sports venues, playgrounds and other details from OpenStreetMap (ODbL),
  plus short lists of sports venues, clubs, play centres and family attractions checked against official pages. Every place
  page names its sources and the date they were checked.

- **Travel**: stops and stations from NaPTAN as published on DataMapWales (OGL v3.0).
  Live departure boards from National Rail Enquiries' Live Departure Board service via the
  Rail Data Marketplace (needs a free key in the `RAIL_DATA_KEY` Supabase secret). Each
  board names National Rail Enquiries and the time it was generated.

- **Book a table links**: the `check-bookings` function follows each website's robots.txt. Admin → Eat, drink and
  visit → Book a table links switches the weekly checks on or off and sets links by hand.
- **Weather**: forecasts from MET Norway's Locationforecast service (CC BY 4.0), through the `weather`
  Edge Function. No key is needed. MET Norway requires callers to identify themselves: the function
  sends `SITE_URL`, or the first of `ALLOWED_ORIGINS`.
- **Britannia Bridge, A55 and Menai Bridge**: restrictions and incidents from Traffic Wales's open incident feeds (English and Welsh), through the
  `bridge-status` Edge Function. No key is needed; Traffic Wales must be credited.

Reference localities and categories are written for this project. External sources
(OpenStreetMap, NaPTAN, National Rail, TrawsCymru and others) will each be documented
with licence and attribution as their adapters are added.

## Business prospects and sample pages

Admin → Business prospects lists Anglesey businesses for outreach. **Import from open data**
calls the `import-prospects` Edge Function, which runs with the administrator's own token
(the database re-checks administrator access with two-factor sign-in). It needs no
secrets beyond `ALLOWED_ORIGINS`. Re-running it updates details and never overwrites
status or notes.

The **Sample page** toggle makes a private draft page in the business's niche layout and
shows a preview link once (only its hash is stored; it expires after
`prospects.preview_days`, default 60). The business signs in from that link and claims the
page; an administrator approves it as with any claim. Before contacting a business,
check the Telephone Preference Service for sole traders and partnerships, and mark
anyone who declines as **Do not contact**, which blocks sample pages for them.

## Communities

Community boundaries, county wards and the ward map ship in a migration, so the pages work
as soon as it's applied. Admin → Communities → **Refresh now** runs the
`import-community-data` Edge Function to load GP surgeries, police teams, pharmacies,
dentists, libraries, post offices, hospitals and bus routes. Run it after the first
deployment and then every month or so. County councillors are entered by hand with a
"checked on" date, because names change at elections and by-elections. The next county
council elections are due in May 2027.

**Local help** (`/local-help/`) lists helplines, food banks, Citizens Advice offices and
defibrillators. Helplines, food banks and advice offices are edited under Admin →
Communities; check each one on the provider's own page, then update its checked date.
Christmas notices hide themselves after their last day, so review them each December.
Defibrillators come from OpenStreetMap with **Refresh now**. The British Heart Foundation's
register (The Circuit) can't be used without its written consent, so the page links to its
DefibFinder instead. Cabinet codes are never stored.

**Local history** (`/local-history/`, and `/community-history/?slug=` for each community) shows short entries in our own
words, each with the page it was checked against, and links to history websites and records. Both are edited under Admin →
Communities. Say so when an entry is a legend, and check the links about once a year.

**Learn Welsh** (`/learn-welsh/`) has first phrases, courses, YouTube channels, podcasts, dictionaries and place-name words.
**The story of Welsh and Wales** (`/story-of-welsh/`) is an interactive timeline, with a source and a picture for every
moment. Links are edited under Admin → Communities →
Learn Welsh; give a course programme a last day and it hides itself. Phrases, place-name words and timelines are in
`src/lib/learn-welsh.ts` and `src/lib/i18n/welsh-en.ts` and `welsh-cy.ts`. Look for a new course programme each summer and
January, and check the links about once a year. A new moment needs a line in `languageStory` or `walesStory`, its wording
and picture caption in both languages, and a picture under `history` in `src/lib/content-photos.json`; the unit tests say
which is missing.

**Defibrillator map** (`/defibrillators/`) shows the same defibrillators with the reader's live position, once they
allow it. The position stays in the page: it is never sent to us or stored. The dashed line and distances are
straight-line, and the walk and drive buttons hand over to the phone's own maps app, because the free public routing
servers aren't meant for live services. The list, page and scripts are saved on the device, so all but the map
pictures works with no signal.

**Community radio** (`/radio/`) is off until an administrator turns it on (Admin → Radio). The station itself runs
on a hosted [AzuraCast](https://www.azuracast.com/) service, which plays the music, schedules information clips and
has the presenters' live desk. To set it up:
1. In AzuraCast, create the station, switch on its public page and AutoDJ, and turn on streamers for live shows.
2. In Admin → Radio, paste the public page address (`https://host/public/name`), save, and press **Check the station**.
3. Approve music in Admin → Radio, download each file and add it to the station's media library. Upload local
   information clips to AzuraCast directly, in a playlist with its own schedule and end date.
4. When Admin says "Take these off the station now", delete those files from AzuraCast: their permission has ended.

## Island Updates, What's On and the feed bots

Feeds live in `feed_sources`, managed under Admin → News and events. **Fetch now** runs the
`fetch-feeds` Edge Function with the administrator's own token. **Switch automatic
updates on** schedules a pg_cron job that calls the same function every 15 minutes. The
database generates the shared secret at that moment and keeps it in a private table, so
there is nothing to configure beyond `ALLOWED_ORIGINS`. News feeds keep only a headline,
a short excerpt and a link to the publisher. Add feeds only from publishers whose terms
allow headline use. Feeds set to **Moderator reviews each item**, and items matching
`feeds.review_terms`, wait in the moderation approval queue. Members' events need
approval while `moderation.policy → module_approval.event` is true, which is the default.

What's On also reads organisers' own web pages once a day: title, date, venue, price and a link, never their
descriptions or pictures. New events wait under **Events waiting for you** in Admin → News and events, to be ticked
and added together. An event that its organiser drops comes down by itself after about a day and a half.
- **Cadw** (Anglesey sites only) is on. Its text is under the Open Government Licence.
- **Canolfan Ucheldre Centre** is off until its team agrees. Record who said yes in the same place to switch it on.
- For another organiser, ask first, then use **Add a feed** with a calendar address (.ics) or an event page whose
  site has schema.org event markup. A page without that markup needs its own parser in `_shared/event-pages.ts`.
Visit Anglesey, Visit Wales, Eventbrite, Skiddle and Ticketmaster are not read: their terms need permission first,
or don't allow this use.

## Jobs board

Members' jobs need nothing setting up: they wait in Admin → Moderation, and come down on their closing date.

Jobs from Adzuna start once a key is in place:
1. Register at [developer.adzuna.com](https://developer.adzuna.com/) and ask Adzuna to confirm in writing that the
   free key covers this website. Its [terms](https://developer.adzuna.com/docs/terms_of_service) describe the free tier as for evaluation.
2. In Supabase → Edge Functions → Secrets, add `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`. Never put them in this repository.
3. In Admin → Jobs, press **Fetch jobs now**, then check that automatic updates are on.

Its terms need the Adzuna label on every advert, and don't allow counts or average pay to be published from its data,
so keep both rules when changing the page. Switching the feed off in Admin → Jobs deletes its adverts from the site.

## Business plans, cards and Stripe

Plans, prices, entitlements and advert placements live in `subscription_plans`,
`plan_prices`, `plan_entitlements` and `placements`, so they change without a deploy.
Nothing is sold until `billing.enabled` is switched on in Admin → Settings.

Before launch only Stripe **test** keys work; once the site is live only **live** keys do. Live billing needs
the owner's explicit approval. Setup is the same in both modes:

1. In Stripe, add a webhook endpoint `https://<ref>.supabase.co/functions/v1/stripe-webhook` for
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`.
2. In Supabase → Edge Functions → Secrets, set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL` and `ALLOWED_ORIGINS`.
3. Switch on `billing.enabled`. Plans change only when Stripe's signed webhook arrives;
   the redirect back from Checkout grants nothing.

Prices, products and portal settings are created in Stripe automatically. Changing `plan_prices.amount_pence`
affects new subscribers only.

Administrators can also grant complimentary plans (Admin → Businesses and adverts).

### Adverts run themselves

A business makes its banner while adding itself to the directory, or later under Adverts. An administrator checks
each one once (Admin → Businesses and adverts). `app.run_campaigns` does the rest: it sends a saved advert for
checking when the plan and the listing are ready, gives approved adverts a place, keeps a first-come queue when a
space is full, and stops adverts when the plan or their dates end. It runs through `pg_cron` every ten minutes, and
at once when a plan, a business, a space or a decision changes. `placements.max_active` sets how many adverts share a space.

Header, homepage and category spaces are still sold separately: the business makes a dated campaign, and an
administrator marks it as a standalone booking once it's paid.

## Discount codes

Administrators create codes in Admin → Businesses and adverts → Discount codes. The page
lists repeat advertisers (businesses with at least `ads.repeat_advertiser_min_campaigns`
reviewed campaigns). A code can be tied to one business or open to anyone, and limited
by plan type (advertising or directory), duration, uses and expiry. The business sees
its code on its Plan page. Every code change is audited, including deleting one.

Codes are copied to Stripe as promotion codes, so they work both on the Plan page and in the code box on
Stripe's payment page, with the same limits (`supabase/functions/_shared/promos.ts`). `promo-sync` does it when
an administrator creates a code, switches one on or off, or deletes one. `billing-checkout` does it again for the codes the
business could use, so older codes and any that failed are picked up. A code for one business is copied when that
business first starts to pay, because Stripe ties it to their billing account. Make codes on the site, not in
Stripe. Each plan has one Stripe product (`hello-anglesey-<plan>`), which is how Stripe knows which plans a code
covers; Stripe fixes that list when the code is copied, so a plan added later needs new codes.

## Charity transparency

The public page `/en/transparency/` states that `transparency.charity_percent` (25%) of
all site revenue goes to a charity chosen each year, and that the rest pays for hosting,
maintenance and development. Administrators set each year's charity, record income
received outside Stripe and record donations paid (with a bank reference) in Admin →
Businesses and adverts → Charity and revenue. The tally appears on the public page only
when `charity.tally_public` is switched on. It counts recorded money only, and the demo
site never shows test payments as revenue.

## Donations to the charity

Visitors can give to the year's charity by card at `/en/donate/`. The payment is made on the **charity's own Stripe
account** (Stripe Connect, direct charges): Stripe's rules don't allow one account to accept donations on behalf of
someone else, and this way the site never holds the money. Donations are kept in `donations`, apart from the site's
income and the 25% pledge. The public account is on the charity commitment page.

Everything about charity, this page included, is hidden while **Charity section** (`module.charity`) is off in Admin →
Settings. It starts off.

Donations are off until `donations.open` is switched on, and the page also stays closed until this year's charity has a
registered number, a date it agreed in writing, and a Stripe account that is ready. Next year's charity can be set up in
advance; it takes over on 1 January (UK time). A donation started before then still goes to the charity the donor saw.

One-off setup:

1. In the site's Stripe account, apply for **Connect** and complete the platform profile. Ask Stripe to confirm it is happy with
   collecting for one named charity, because it lists crowdfunding platforms as restricted.
2. Add a second webhook endpoint `https://<ref>.supabase.co/functions/v1/donation-webhook` for events on **connected
   accounts**: `checkout.session.completed`, `charge.refunded`, `charge.dispute.closed` and `account.updated`.
3. In Supabase → Edge Functions → Secrets, set `STRIPE_DONATIONS_WEBHOOK_SECRET` to that endpoint's signing secret.

Each year, in Admin → Businesses and adverts → Charity and revenue: save the charity with its number and the date it agreed, send
it the private set-up link, and switch on **Take donations** once all three steps are done. Refunds are made in the
charity's Stripe account and reach the public account by themselves. The amounts offered, the limits and the usual card
fee shown to donors are the `donations.*` settings.
