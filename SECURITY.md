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
| Accounts, admin, member profiles, previews and invitation links always `noindex`; the whole site while the search engine switch is off | page and layout metadata, `usePageMeta` |
| Staff privileges require two-factor sign-in (AAL2) for both moderators and admins | `app.is_staff()`, `app.is_admin()`, DB tests |
| Moderators cannot ban, trust, lift either, restrict staff or change their own status | `moderation_set_member_status`, policy, DB tests |
| Role, launch-stage and maintenance changes need a reason; stage changes need typed confirmation | `admin_*` functions, DB tests |
| Moderation bot: word rules run inside the database as something is posted, so they can't be skipped; members can't write rules, decisions or strikes; every automatic strike can be put to an administrator, and the bot never decides a review | `app.bot_review`, `app.give_strike`, `appeal_strike`, `admin_decide_appeal`, DB tests |
| AI check: the public function takes no input about what to check, only the service role can claim or save, a listing changed meanwhile is checked again, monthly limit held in the database, listing text treated as data, never as instructions | `moderate-content`, `moderation_ai_claim`, `moderation_ai_save`, DB and unit tests |
| Email alerts: the public function takes no input, only the service role can claim or record, hourly limits held in the database; reporters, report details, private messages and child safety titles are never emailed, and titles can't become links | `moderation_alerts_*`, `_shared/alerts.ts`, DB and unit tests |
| Feedback form: each message needs a Cloudflare Turnstile pass made on that form, checked on the server, and is refused if there is no clear answer; hourly and daily limits held in the database; only administrators read messages, and nothing a visitor wrote is shown publicly | `feedback`, `_shared/feedback.ts`, `feedback_submit_internal`, DB and unit tests |
| Moderation decisions logged append-only with reasons | `moderation_actions`, DB tests |
| Member emails visible to administrators only | `admin_search_members`, DB test |
| Interest sign-ups: tokens stored only as SHA-256 hashes, 48-hour expiry, single use | `register_interest_internal`, `verify_interest`, DB tests |
| Sign-up rate limits per hashed IP and per email; honeypot field; uniform responses | Edge Function, DB tests, unit tests |
| Sample data can't be loaded from the site or on live; removal keeps real records, sign-ups and staff | `app.seed_demo_data`, `app.remove_demo_data`, DB tests |
| Listings start as drafts; status, expiry and moderation fields can't be set by members; publication runs the policy server-side | `app.guard_listing_write`, `marketplace_submit_listing`, DB tests |
| Freebay can't carry a price; categories must match the marketplace and accept listings | Table checks, `app.check_listing_category`, DB tests |
| Posting limits: active listings, new listings per day, saved searches (all from `site_settings`) | Triggers and policy function, DB tests |
| Private messages readable only by the two members; staff see a message only once it's reported | `messages_parties` policy, DB test |
| Messages sent only through checked functions: blocks, hourly limit, daily new-contact limit, same-text-to-many detection | `app.send_message`, `marketplace_contact_seller`, DB tests |
| One live hand-over per item; only the named receiver can confirm or dispute; confirmed hand-overs can't be cancelled | `exchanges_one_per_listing`, `marketplace_*_exchange`, DB tests |
| Members can't publish a job past approval, post one as Adzuna's or read other people's unapproved jobs; closed jobs stop showing without waiting for a clean-up; jobs from the feed can only link to Adzuna | `job_save`, `app.job_public`, `jobs` policies, `jobs_feed_save`, DB tests, unit tests |
| Members can report only listings that aren't theirs and messages sent to them | `app.can_report`, DB test |
| Photos stored under the owner's folder in storage, checked against the listing's owner, JPEG/PNG/WebP up to 5 MB | Storage policies, `app.check_listing_image`, bucket limits, DB test |
| Collection shown by town or village only; no address field exists | Schema |
| Paid business fields and sections appear only while the plan includes them; limits enforced in the database | `app.guard_organisation_write`, `app.check_business_content`, section policies, `business_page`, DB tests |
| Ownership claims decided only by administrators, never their own, with an audited reason | `admin_decide_claim`, DB tests |
| Stripe: live keys accepted only while `launch_state` is live, and test keys and events refused there; webhook signature checked; each event processed once; older events can't overwrite newer state; redirect back grants nothing | Edge Functions, `billing_record_event`, `billing_apply_subscription`, DB and unit tests |
| Invitation-only stage: a new account is refused by the database without an unused, unexpired link, however it is made; links are random, single-use, stored as hashes, and made only by administrators | `app.check_invitation`, `admin_create_invitation`, DB tests |
| New accounts are held by the database until staff approve them, while `signups.approval` is on; `app.member_status` reports them as suspended, so every posting check stops them; members can't change their own approval or see who decided it; each decision is audited. With `signups.email_approval` on, only a confirmed email address that Supabase Auth wrote to approves an account, never one staff turned down, and each of that member's listings needs its own emailed code until staff authenticate them | `app.hold_signup`, `app.approve_by_email`, `marketplace_submit_listing`, `marketplace_confirm_listing`, `app.member_status`, `app.guard_approved`, `admin_decide_signup`, DB tests |
| Only administrators can delete a member, with a reason, and never themselves, staff or the main administrator, even if that account has lost its role; files go first, and the account stays if any are left; audited without a name or email | `admin_delete_member`, `app.member_deletion_blocks`, storage policies, DB tests |
| Only its owner or an administrator (with a reason) can remove a business; an owner can't do it while suspended or reported; pictures go first; audited without its name | `business_remove`, `app.business_removal_blocks`, storage policies, DB tests |
| Founding places: only a business's owner or manager can take one, once, under a lock so the last place can't go twice; members can't set the badge, dates or plan | `founding_join`, `app.guard_founding_badge`, DB tests |
| Billing functions run as the service role only; members can't write subscriptions or payments | Grants, DB tests |
| Adverts: https destinations only, exact creative sizes, admin review of every advert, including automatic ones, and placement capacity; serving re-checks plan and dates | `app.check_advertisement`, `admin_campaign_action`, `app.campaign_serving`, DB tests |
| Ad statistics store only a hashed per-browser token, once per hour; automated traffic kept apart | `record_ad_event`, `ad_events` unique key, DB test |
| Discount codes created, switched and deleted only by administrators, audited; a business sees only its own; checkout re-checks business, plan type, expiry and uses, and Stripe enforces them too | `admin_create_promo_code`, `admin_delete_promo_code`, `promo_business_read`, `billing_promo_for_checkout`, DB tests |
| Donations are paid straight to the charity's Stripe account; open only with the switch on, a dated agreement and a ready account; a new charity never inherits the last one's agreement or account; only signed connected-account events mark one paid | `app.donation_target`, `app.charity_changed`, `donation-webhook`, DB tests |
| Charity tally hidden until switched on; counts recorded money only; demo site never reports test payments; donations and income records audited | `charity_tally`, audit triggers, DB test |
| What an administrator approved is what runs: an advert and its picture are fixed from submission until it is withdrawn, and a listing's photo stays with the listing it was checked for | `app.guard_advert_write`, `app.advert_file_locked`, column grants, storage policies, DB tests |
| Suspended and banned members can't change business pages, offers, adverts or files | `app.guard_active_member`, storage policies, DB tests |
| Members' profiles can't be listed: only the member, staff and people they have dealt with can read one | `profiles_read`, `app.knows_member`, DB test |
| A public business record leaves out the contact person and the member who made it | Column grants on `organisations`, DB test |
| Visits are counted without cookies, internet addresses or accounts: a random token held in the page's memory, stored only as a hash and deleted when the visit ends, leaving totals. Only the first administrator the site had (`app.main_admin`) can read them | `record_visit`, `admin_visitor_statistics`, DB and unit tests |
| Open-data businesses are published only by an administrator; likely one-person or home businesses can't be added in bulk; phone and email never leave the administrators' list | `admin_decide_listings`, `admin_list_held`, `app.list_prospect`, DB and unit tests |
| Anyone can take down an unclaimed listing, but only so many a day, never one being claimed or that an administrator put back; the rest wait | `business_listing_request`, DB test |
| Event posters are added and removed only by administrators, with the organiser's permission recorded; that note never reaches visitors | `event_posters` policy, `admin_event_poster_set`, storage policies, DB test |
| A picture an organiser sends stays private until an administrator approves that exact file; organisers can take pictures off their own events but never put one there | `event-pictures` bucket and storage policies, `admin_event_picture_decide`, DB test |
| Visitors who aren't signed in have no write access to any table, whatever the policies say | Grants, DB test over every table |

New columns on `organisations` need a `grant select` before the site can read them.
The DB tests run with the same default rights Supabase gives its API roles (`supabase/tests/auth_shim.sql`),
so a migration that forgets to take a right away fails there.

Photos are re-encoded in the member's browser before upload (`src/lib/images.ts`), which removes EXIF data
including GPS position. Someone calling the storage API directly can still upload their own unstripped photo.

## Required before public launch (tracked in ROADMAP.md)

- CAPTCHA: the forms support Cloudflare Turnstile; switch it on (README "Launch checklist").
- Online Safety Act: record an illegal content risk assessment and a children's access assessment within three months of opening.
- Backup/restore test, incident response playbook, UK GDPR review, CMA review-platform
  guidance review — Phase 9.

## Reporting a vulnerability

Contact the project owner privately. Do not open a public issue.
