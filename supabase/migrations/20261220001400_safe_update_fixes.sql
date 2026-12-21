-- Fix: Supabase loads pg-safeupdate for API requests, which refuses DELETE and UPDATE statements
-- without a WHERE clause. Two admin functions had one, so "Reset demo data" and switching
-- automatic feed updates on or off failed on Supabase (local PostgreSQL doesn't load it).
-- Same functions, with an explicit "where true". tests/unit/migrations.test.ts now checks for this.

create or replace function app.reset_demo_data(p_actor uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  run_id uuid;
  removed integer;
  seeded integer;
begin
  if app.current_environment() <> 'demo' then
    raise exception 'Demonstration data can only be reset in the demo environment' using errcode = 'insufficient_privilege';
  end if;
  insert into migration_runs (kind, started_by) values ('demo_reset', p_actor) returning id into run_id;

  delete from reports where origin = 'demo';
  delete from moderation_queue where origin = 'demo';
  delete from marketplace_listings where origin = 'demo';
  delete from promo_codes where origin = 'demo';
  delete from charity_donations where origin = 'demo';
  delete from offline_revenue where origin = 'demo';
  delete from charity_years where origin = 'demo' and not exists (
    select 1 from charity_donations d where d.charity_year = charity_years.year);
  delete from organisations where origin = 'demo';
  -- Only seeded sample accounts are removed; staff accounts on the demo site are kept.
  delete from auth.users u
   where u.id::text in (select record_id from demo_data_registry where table_name = 'auth.users');
  get diagnostics removed = row_count;
  delete from demo_data_registry where true;

  seeded := app.seed_demo_data();
  update migration_runs set finished_at = now(), status = 'succeeded',
         summary = jsonb_build_object('accounts_removed', removed, 'records_seeded', seeded)
   where id = run_id;
  return run_id;
end $$;

create or replace function public.admin_set_feed_schedule(p_enabled boolean, p_function_url text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_enabled then
    perform app.require(app.scheduling_available(), 'Automatic updates need the pg_cron and pg_net extensions on this database');
    perform app.require(p_function_url ~ '^https://[a-z0-9.-]+/functions/v1/fetch-feeds$', 'That is not the fetch-feeds function address');
    update app.feed_schedule set enabled = true, function_url = p_function_url,
           secret = encode(extensions.gen_random_bytes(32), 'hex'), changed_by = auth.uid(), changed_at = now()
     where true;
    execute $cron$select cron.schedule('mon-connect-feeds', '*/15 * * * *', 'select app.run_feed_schedule()')$cron$;
  else
    update app.feed_schedule set enabled = false, secret = null, changed_by = auth.uid(), changed_at = now()
     where true;
    if app.scheduling_available() then
      execute $cron$select cron.unschedule(jobid) from cron.job where jobname = 'mon-connect-feeds'$cron$;
    end if;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'feed_schedule', 'feed_schedule', 'feeds', jsonb_build_object('enabled', p_enabled), 'Automatic feed updates');
  return public.admin_feed_status();
end $$;
