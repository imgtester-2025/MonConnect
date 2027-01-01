# Architecture

Phase 0 deliverable. Covers hosting, system shape, environments, routes, integrations
and the test strategy. The database design is in [DATABASE.md](DATABASE.md) and the
security model in [SECURITY.md](SECURITY.md).

## 1. Hosting decision

The site is hosted on **shared web hosting** without a VPS: Unlimited Web Hosting UK since 25 December
2026, and IONOS before that. Shared hosting serves static files, so the app is split in two:

| Layer | Runs on | Responsibilities |
| --- | --- | --- |
| Website | Unlimited Web Hosting UK (shared cPanel hosting) | Next.js **static export** (`out/`): HTML, JS, CSS, PWA files, `.htaccess` security headers |
| Backend | Supabase (managed, London region `eu-west-2`) | PostgreSQL + PostGIS, Auth, Storage, row-level security, Edge Functions, scheduled jobs (`pg_cron`) |
| Payments | Stripe (hosted Checkout and Customer Portal) | Subscriptions; webhooks go to a Supabase Edge Function |
| Email | Resend (or equivalent) via Supabase Auth SMTP and Edge Functions | Verification, sign-in links, notifications |

Why this shape:

- No server to patch or keep running; the web host only serves files.
- Every read and write from the browser goes through Supabase with the visitor's own
  token, so **row-level security is the enforcement point**. The browser is never trusted.
- Work that needs secrets or must not be done by the browser (Stripe webhooks, feed
  ingestion, moderation automation, emails) runs in Supabase Edge
  Functions with secrets held in Supabase, never in this repository or the static build.
- Migrations are plain PostgreSQL, so the database can move to self-managed hosting later.

Trade-offs accepted:

- No server-side rendering per request. Public pages that change often (listings,
  events) are rendered in the browser from Supabase; shareable URLs still work, but
  search engines see less content for brand-new listings. Static pages (modules, places
  imported in bulk) can be regenerated on a schedule if SEO for them matters.
- Long-running feed ingestion must fit Edge Function limits (chunked, scheduled runs).
  If a feed needs a persistent worker, that one piece can move to a small worker host
  without changing the website.

If hosting changes to Vercel or a VPS later, remove `output: "export"` from
`next.config.ts` to gain server rendering; the rest of the code keeps working.

## 2. Environments and demo isolation

Each environment is **a separate Supabase project and a separate static build**:

| Environment | Supabase project | Build flag | Billing keys |
| --- | --- | --- | --- |
| Demo (public site before launch) | `mon-connect-demo` | None | Stripe test mode only, billing flag off |
| Live (private beta → soft launch → public live) | `mon-connect-live` | None | Stripe live keys only after explicit approval |

Isolation is enforced in four places, not only by labels:

1. Separate databases, storage buckets and analytics.
2. `launch_state.environment` changes only through `admin_set_site_live` and
   `admin_open_by_invitation` (Admin → Launch), with a typed
   confirmation, a reason and an audit entry. A live database rejects any row with `origin = 'demo'`
   (trigger `app.guard_record_origin`).
3. Content tables carry an `origin` column defaulting to `genuine`; only
   `app.seed_demo_data` marks records `demo`, and registers them in `demo_data_registry` for removal.
4. Until launch member sign-up is closed (people use the interest registry instead). It holds no sample content.

**Invitation only.** Stage `private_beta` sits between demo and the public launch: anyone can look around, and
an account needs a one-use link from Admin → Launch. The link opens the founding page
and carries `?invite=` on to sign-up. A trigger on `auth.users` (`app.check_invitation`) enforces it, so accounts
added in the Supabase dashboard are refused at this stage too. Moving to `public_live` opens sign-up to everyone
and starts the founding businesses' free months.

**Approving members.** While `signups.approval` is on (Admin → Settings, on from the start), a new account can sign
in and look around, but can't post, message members or order anything until staff approve it in Admin → Members.
Accounts made with an invitation link skip this. Switching it off affects accounts made from then on; it doesn't
approve anyone already waiting.

**Welcoming members.** While `members.welcome` is on (Admin → Members → Welcome message, off from the start),
`app.send_welcome()` sends each member one message from the team, when staff approve them or, if they weren't held,
when they confirm their email. `welcome_messages` records who has had it. Wording is the `members.welcome` setting.
Turning it on also sends to everyone already in who hasn't had one. A failed send never blocks a sign-up; the
member stays on the list there.

**Feedback.** The page `feedback` is open to visitors. Its form shows only in a build with `NEXT_PUBLIC_TURNSTILE_SITE_KEY`,
and the `feedback` Edge Function refuses everything until `TURNSTILE_SECRET_KEY` is set, so nothing arrives unchecked.
Links to the page appear with the form. Admin → Feedback says which half is missing.

**Switching.** The one hosted project moves from demo to live with the switch on Admin → Launch. Sign-up
follows `launch_state.stage` in the browser (`useSiteState`), so it opens at once. Page metadata,
the sitemap and the app manifest are static, so `scripts/site-state.mjs` reads the switches
before each deploy (every merge, every morning, or by hand).

**Main menu.** `mainNav` in `src/lib/routes.ts` is the original menu; Admin → Menu editor saves changes to it in
`menu.main`. `scripts/site-state.mjs` puts the saved menu into each build, the browser re-reads it on every visit and
keeps a copy on the device, so a change shows at once. New pages still go in `mainNav`,
with an icon in `src/lib/menu-icons.ts`.

**Search engines.** The `site.search_engines` flag (Admin → Settings) lets search engines list the public pages,
whatever the launch stage. Private pages say `noindex` themselves. `robots.txt` blocks nothing, because a blocked
page's `noindex` is never read. Pages that load a record from `?id=` or `?slug=` set their title and canonical
address in the browser with `usePageMeta`, and the sitemap lists them as they were when the site was built.

The Puffin Card section works the same
way through the `module.puffin_card` flag, and `module.puffin_coming_soon` shows it as coming soon with
ordering, applications and offers closed. `module.charity` hides the charity commitment and donation pages,
their links and the promise wherever it is repeated, and closes donations. The Local radio card on Communities follows
`module.local_radio` in the browser only.

Genuine interest registrations collected on the demo site are the only records migrated
to live, through an explicit, logged `migration_runs` job (Phase 3/10).

## 3. Application structure

```
src/
  app/
    (root)/            "/" — picks English or Welsh in the browser and redirects
    [locale]/          every public page, statically generated for en and cy
      [module]/        travel, eat-drink, places, sport-leisure, freebay, for-sale, businesses, whats-on, updates, help, advertise, privacy, terms
      account/         sign-in, sign-up, overview (client-side, Supabase Auth)
      search/          island-wide search (place names now; listings etc. as modules ship)
      offline/         PWA offline fallback
    manifest.ts, robots.ts, sitemap.ts
  components/          shared UI (header, footer, auth forms, status notices)
  lib/
    i18n/              English + Welsh dictionaries, locale negotiation
    auth/              capability matrix (mirrors RLS), input validation
    moderation/        publication policy (spec §9.1)
    supabase/          browser client
    env.ts             validated public build settings
supabase/
  migrations/          schema, RLS, functions (portable SQL)
  migrations/…_reference_data.sql   genuine reference data (localities, categories, plans, flags)
  config.toml          Supabase GitHub integration (migrations and Edge Functions deploy from main)
  tests/auth_shim.sql  test-only stand-in for Supabase's auth schema
  functions/           Edge Functions (from Phase 3: interest registry, webhooks, feeds)
scripts/db-test.mjs    database security tests
tests/unit/            Vitest unit tests
```

### Bilingual approach

- URLs are prefixed by locale: `/en/travel/`, `/cy/travel/`. Slugs stay English so links
  are stable; page titles, headings and metadata are translated, and `hreflang`
  alternates are emitted.
- Interface wording lives in `src/lib/i18n/en.ts` and `cy.ts`. The type system and a unit
  test require Welsh to define every English key with the same placeholders.
- From Phase 2, admins can override any key through the `translations` table, with a
  `reviewed_by_fluent_speaker` flag. All Welsh is draft until a fluent speaker reviews it.
- Content records store both languages side by side (`name_en`, `name_cy`, etc.).

## 4. Route map

| Route | Phase | Notes |
| --- | --- | --- |
| `/` | 1 | Browser language negotiation, remembers choice |
| `/{en,cy}/` | 1 | Homepage: alerts panel (honest unavailable state), module tiles, latest listings, events, register interest |
| `/{locale}/search/?q=` | 1 → 4–8 | Place names in Welsh/English/aliases now; listings, businesses, places, events added per phase |
| `/{locale}/register-interest/` | 3 | Interest registry with email verification |
| `/{locale}/account/sign-in/`, `sign-up/`, `account/` | 1 | Supabase Auth; sign-up disabled in demo |
| `/{locale}/account/listings/`, `listings/edit/?id=`, `messages/?c=`, `saved/` | 4 | Member dashboard: my listings and hand-overs, post/edit with photos, inbox, saved listings and searches |
| `/{locale}/businesses/`, `business/?slug=` | 5 | Directory and entitlement-aware business pages with claim and enquiry |
| `/{locale}/account/business/?org=&tab=` | 5 | Business dashboard: details, page content, plan and billing, enquiries, adverts |
| `/{locale}/advertise/`, `/{locale}/transparency/` | 5 | Plans and placements from the database; charity pledge and optional tally |
| `/{locale}/founding-business/` | 5 | The founding offer, with the real number of places left; the page to send to businesses |
| `/{locale}/admin/commercial/` | 5 | Claims, campaigns, complimentary plans, merges, discount codes, charity records (admins) |
| `/{locale}/freebay/`, `/{locale}/for-sale/` | 4 | Browse with search, category, area, condition and (For Sale) price filters, kept in the URL |
| `/{locale}/listing/?id=` | 4 | Listing detail for both marketplaces |
| `/{locale}/marketplace-safety/` | 4 | Safe exchange and scam advice |
| `/{locale}/businesses/`, `/{locale}/businesses/view/?slug=` | 5 | Directory, claims |
| `/{locale}/business/` | 5 | Business dashboard |
| `/{locale}/advertise/` | 5 | Plans, campaign management |
| `/{locale}/explore-anglesey/` (`?area=`, `?spot=`, `?show=`, `?view=map`) | 6 | Attractions and hidden gems on a map of six areas, with costs and live directions |
| `/{locale}/eat-drink/`, `/{locale}/places/`, `/{locale}/sport-leisure/`, `/{locale}/whats-on/`, `/{locale}/updates/` | 6 | Discovery and events, list and map views |
| `/{locale}/jobs/`, `/jobs/post/`, `/{locale}/job/?id=` | – | Jobs board: jobs posted by members and jobs from Adzuna, which open on Adzuna |
| `/{locale}/travel/` + `/travel/rail/`, `/travel/bus/`, `/travel/ferry/`, `/travel/roads/`, `/travel/planner/` | 7 | Transport hub with departure-board alternative |
| `/{locale}/radio/`, `/radio/send/` | – | Community radio player, and the form artists send music with; hidden until an administrator turns it on |
| `/{locale}/admin/…` | 2 | Admin centre (staff only; MFA required). Long pages are split into tabs listed in `src/lib/admin/tools.ts`, each with its own `#` address |
| `/{locale}/admin/visitors/` | – | Live visitor statistics, for the main administrator only |
| `/{locale}/help/` | 9 | Help, safe exchange and scam guidance |

Detail pages use query parameters (`?id=`) because the site is exported statically; they
are still shareable and canonical.

## 5. Integration strategy

All external data goes through **provider adapters** in Edge Functions that write to
staging tables (`source_records`) with provenance, licence and timestamp. Pages only read
the database, never third-party APIs directly, so missing credentials or outages show as
a clear unavailable/stale state instead of breaking a page.

| Source | Use | Status to verify before promising |
| --- | --- | --- |
| National Rail Darwin | Live departures/arrivals for Holyhead, Valley, Rhosneigr, Ty Croes, Bodorgan, Llanfairpwll, Bangor | Registration on the Rail Data Marketplace; licence terms |
| Network Rail Open Data | Train movement events for estimated positions | Account approval; positions always labelled *estimated* |
| TrawsCymru Open Data, Traveline Cymru | Bus timetables | Dataset coverage of Anglesey services; licence |
| NaPTAN | Stops and stations | Open Government Licence |
| Bus Open Data Service | Live bus positions where available | **Not guaranteed for Anglesey**; test real coverage first |
| Traffic Wales | Britannia Bridge restrictions; incidents on the A55 and Menai Bridge. Not council roads | Open RSS feeds, updated every five minutes, no registration, credit required (`bridge-status`). The exact wording on the roadside signs is a separate DATEX II feed that needs an application to Traffic Wales |
| Community radio (AzuraCast, hosted) | Automatic playing, stream, live desk | Not signed up yet. `radio-now` reads the station's public now-playing feed; the audio goes straight to listeners |
| Ferry operators (Holyhead) | Schedules/status | No licensed feed found (Dec 2026). Irish Ferries' published timetable is kept by hand in `ferry_sailings`; live status is a link to each operator. Stena Line's website terms need its written consent before its times are reused |
| Adzuna (jobs) | Job adverts on Anglesey | Needs a free key. Terms (Dec 2026): name and link on every advert, closed jobs removed, no published counts or averages. The free tier is described as for evaluation, so written confirmation is needed. Never yet called with a real key |
| Find a Job, NHS Jobs, council jobs, Reed | Links only | No terms found that allow their adverts to be republished |
| Met Office / licensed tide provider | Forecast, warnings, tides | Licence and fees |
| OpenStreetMap, Wikidata, Visit Wales, council data | Places, attractions, eateries | Attribution; ODbL obligations for OSM |

Transport data uses four explicit statuses (spec §3.5): `live`, `estimated`,
`scheduled`, `unavailable/stale`, with per-provider freshness thresholds.

## 6. Test strategy

| Layer | Tool | Runs | Covers |
| --- | --- | --- | --- |
| Unit | Vitest (`npm test`) | Every commit | i18n completeness, locale handling, permissions matrix, publication policy, validation |
| Database security | `npm run test:db` against PostgreSQL 16 + PostGIS | Every commit (CI service container) | RLS, role escalation, audit immutability, demo/live isolation, account bootstrap, search |
| Phone width | `npm run test:width` against the built site, Supabase stubbed | Every commit | Every page in both languages at 320 and 360 px and with enlarged text, signed in, menu closed and open: nothing past the screen edge |
| Static checks | ESLint, `tsc --noEmit`, `next build` | Every commit | Types, accessibility lint rules, export succeeds |
| End-to-end | Playwright (from Phase 3) | Before each phase sign-off | Spec §13.1 acceptance journeys on mobile and desktop, keyboard navigation, Welsh/English switching |
| Edge Functions | Deno tests (from Phase 3) | Every commit | Webhook signature/idempotency, feed adapters with recorded fixtures, stale-feed fallbacks |
| Accessibility | axe in Playwright + manual screen reader pass | Phase 9 | WCAG 2.2 AA |

Every acceptance test in spec §13.1 maps to an automated test by the phase that delivers
the feature; [ROADMAP.md](ROADMAP.md) tracks them.
