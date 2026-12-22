-- Môn Connect – remove the demonstration content from the site.
--
-- The demo listings, businesses, members, places, events, updates, reviews, adverts, charity,
-- conversations and cards are deleted, the nightly reset that re-created them is switched off,
-- and "Reset demo data" is withdrawn.
--
-- Until now every record added on this database was marked 'demo' by default, including real ones
-- (staff accounts, imported business prospects). So the removal goes by what was seeded, not by
-- origin alone, and everything that remains is marked 'genuine'.

-- ---------------------------------------------------------------------------
-- New records are genuine unless the sample-data function is creating them.
-- ---------------------------------------------------------------------------
create or replace function app.default_origin() returns public.data_origin
language sql stable as $$
  select case when current_setting('app.seeding_demo', true) = 'on' then 'demo'::public.data_origin
              else 'genuine'::public.data_origin end
$$;

-- Sample data remains available for local development and preview branches only (supabase/seed/demo.sql).
alter function app.seed_demo_data() rename to seed_demo_all;
revoke execute on function app.seed_demo_all() from public, anon, authenticated;
create function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  perform set_config('app.seeding_demo', 'on', true);
  n := app.seed_demo_all();
  perform set_config('app.seeding_demo', 'off', true);
  return n;
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Nothing can re-create the samples on the hosted site.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'demo-nightly-reset';
  end if;
end $$;
drop function public.admin_reset_demo_data(text, text);
drop function app.reset_demo_data(uuid);

-- Free sample cards are withdrawn: card orders stay closed until payments are switched on.
create or replace function app.pass_ordering_mode() returns text
language sql stable security definer set search_path = public as $$
  select case when coalesce((select enabled from feature_flags where key = 'billing.enabled'), false)
              then 'checkout' else 'closed' end
$$;
drop function public.pass_demo_complete(uuid);

-- ---------------------------------------------------------------------------
-- Fix: the moderation log is append-only, but its links are "on delete set null", so deleting any
-- record a moderator had acted on was refused. A link may now be cleared by that delete, and only
-- by it; the entry itself still can't be changed or removed.
-- ---------------------------------------------------------------------------
create or replace function app.append_only() returns trigger
language plpgsql as $$
declare
  links constant text[] := array['report_id', 'queue_item_id', 'listing_id', 'event_id', 'update_id', 'review_id'];
begin
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1
     and to_jsonb(new) - links = to_jsonb(old) - links
     and not exists (select 1 from unnest(links) l
                      where to_jsonb(new) ->> l is not null and to_jsonb(new) ->> l is distinct from to_jsonb(old) ->> l) then
    return new;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;

-- ---------------------------------------------------------------------------
-- Removal. A record is a sample if it was registered when seeded, or is marked 'demo' and carries
-- the "Demo:" label. Anything attached to a sample (messages, reviews, offers) goes with it.
-- ---------------------------------------------------------------------------
create function app.is_seeded_demo(p_table text, p_id text, p_origin public.data_origin, p_label text) returns boolean
language sql stable set search_path = public as $$
  select p_origin = 'demo' and (coalesce(p_label, '') like 'Demo:%'
    or exists (select 1 from demo_data_registry d where d.table_name = p_table and d.record_id = p_id))
$$;
revoke execute on function app.is_seeded_demo(text, text, public.data_origin, text) from public, anon, authenticated;

create function app.remove_demo_data() returns uuid
language plpgsql security definer set search_path = public as $$
declare
  run_id uuid;
  tbl text;
  n integer;
  removed jsonb := '{}';
  kept jsonb := '{}';
begin
  insert into migration_runs (kind) values ('demo_removal') returning id into run_id;

  -- Pages prepared for a sample prospect, then the sample businesses themselves.
  create temporary table demo_orgs on commit drop as
    select o.id from organisations o
     where app.is_seeded_demo('organisations', o.id::text, o.origin, o.name)
        or o.id in (select p.organisation_id from business_prospects p
                     where app.is_seeded_demo('business_prospects', p.id::text, p.origin, p.name));
  update organisations set merged_into = null where merged_into in (select id from demo_orgs);

  delete from reports r where app.is_seeded_demo('reports', r.id::text, r.origin, r.details);
  delete from moderation_queue q where app.is_seeded_demo('moderation_queue', q.id::text, q.origin, null);
  delete from support_threads s where app.is_seeded_demo('support_threads', s.id::text, s.origin, s.subject);
  delete from reviews r where app.is_seeded_demo('reviews', r.id::text, r.origin, r.title);
  delete from community_updates u where app.is_seeded_demo('community_updates', u.id::text, u.origin, coalesce(u.title_en, u.title_cy));
  delete from events e where app.is_seeded_demo('events', e.id::text, e.origin, coalesce(e.title_en, e.title_cy));
  delete from places p where app.is_seeded_demo('places', p.id::text, p.origin, p.name);
  delete from business_prospects p where app.is_seeded_demo('business_prospects', p.id::text, p.origin, p.name);
  delete from marketplace_listings l where app.is_seeded_demo('marketplace_listings', l.id::text, l.origin, l.title);
  delete from promo_codes c where app.is_seeded_demo('promo_codes', c.code::text, c.origin, c.description);
  -- Every free card was a sample, whoever made it: no payment has been taken on this database.
  delete from pass_orders where origin = 'demo' and amount_pence = 0;
  -- Only while it still carries the Demo label: an administrator may have replaced it with the real charity.
  delete from charity_donations d using charity_years y
   where d.charity_year = y.year and y.origin = 'demo' and y.name_en like 'Demo:%';
  delete from charity_years where origin = 'demo' and name_en like 'Demo:%';
  delete from organisations where id in (select id from demo_orgs);
  get diagnostics n = row_count;
  removed := removed || jsonb_build_object('organisations', n);
  delete from auth.users u
   where u.id::text in (select record_id from demo_data_registry where table_name = 'auth.users');
  get diagnostics n = row_count;
  removed := removed || jsonb_build_object('accounts', n);
  delete from demo_data_registry where true;

  -- What is left was added by people or imported from real sources.
  for tbl in
    select c.table_name from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public' and c.column_name = 'origin' and c.udt_name = 'data_origin' and t.table_type = 'BASE TABLE'
     order by 1
  loop
    execute format('update public.%I set origin = ''genuine'' where origin = ''demo''', tbl);
    get diagnostics n = row_count;
    if n > 0 then kept := kept || jsonb_build_object(tbl, n); end if;
  end loop;

  drop table demo_orgs;
  update migration_runs set finished_at = now(), status = 'succeeded',
         summary = jsonb_build_object('removed', removed, 'kept_as_genuine', kept)
   where id = run_id;
  return run_id;
end $$;
revoke execute on function app.remove_demo_data() from public, anon, authenticated;

select app.remove_demo_data();
