-- Visitor statistics for the main administrator.
--
-- Counts visits without identifying anyone. The browser makes up a random token for each visit and keeps it in
-- memory only. Its hash is held here while the visit lasts, then deleted, so what remains is totals: no internet
-- address, account, cookie or list of the pages one person opened.

-- The one administrator who can see the statistics. The first administrator the site had; others can't change it.
create table app.main_admin (
  id boolean primary key default true check (id),
  user_id uuid not null references auth.users (id) on delete cascade
);
alter table app.main_admin enable row level security;
revoke all on app.main_admin from public;
insert into app.main_admin (user_id)
select user_id from public.user_roles where role = 'admin' order by granted_at, user_id limit 1;

-- A new site's first administrator takes the place when they are made one.
create or replace function app.first_admin_is_main() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into app.main_admin (user_id) values (new.user_id) on conflict do nothing;
  return null;
end $$;
create trigger user_roles_main_admin after insert on public.user_roles
  for each row when (new.role = 'admin') execute function app.first_admin_is_main();

create or replace function public.is_main_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_admin() and exists (select 1 from app.main_admin where user_id = auth.uid())
$$;

-- Visits going on now. Rows go half an hour after the visit was last heard from.
create table app.visits_now (
  visit_hash text primary key,
  page text not null,
  views integer not null default 0,
  started_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index visits_now_seen_idx on app.visits_now (seen_at);

create table app.visit_hours (
  hour timestamptz primary key,
  visits integer not null default 0,
  views integer not null default 0
);

create table app.visit_breakdown (
  day date not null,
  kind text not null check (kind in ('page', 'source', 'device', 'language')),
  value text not null check (char_length(value) between 1 and 60),
  total integer not null default 0,
  primary key (day, kind, value)
);

alter table app.visits_now enable row level security;
alter table app.visit_hours enable row level security;
alter table app.visit_breakdown enable row level security;
revoke all on app.visits_now, app.visit_hours, app.visit_breakdown from public;

create or replace function app.count_visit(p_kind text, p_value text) returns void
language sql security definer set search_path = public as $$
  insert into app.visit_breakdown as b (day, kind, value, total)
  values ((now() at time zone 'Europe/London')::date, p_kind, p_value, 1)
  on conflict (day, kind, value) do update set total = b.total + 1
$$;

-- Called by every page as it opens (p_view) and about once a minute while it is on screen.
-- p_new says a visit is starting, rather than carrying on after a reload. Returns false when the visit isn't counted,
-- so the browser stops calling. Anyone can call this, so everything sent is limited to short, known values.
create or replace function public.record_visit(
  p_visit text, p_page text, p_language text, p_view boolean, p_new boolean, p_source text, p_device text
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  token text;
  seen_views integer;
begin
  if coalesce(char_length(p_visit), 0) not between 16 and 64
     or coalesce(p_page, '') !~ '^[a-z][a-z/-]{0,39}$'
     or coalesce(p_language, '') not in ('en', 'cy') then
    return false;
  end if;
  -- The team's own visits would drown out everyone else's.
  if exists (select 1 from user_roles where user_id = auth.uid() and role in ('admin', 'moderator')) then
    return false;
  end if;

  token := app.sha256_hex(p_visit);
  update app.visits_now set seen_at = now(), page = p_page, views = views + (coalesce(p_view, false))::integer
   where visit_hash = token returning views into seen_views;
  if not found then
    delete from app.visits_now where seen_at < now() - interval '30 minutes';
    -- Far above anything real for this site: stops a script filling the table.
    if (select count(*) from app.visits_now where started_at > now() - interval '1 minute') >= 300 then
      return false;
    end if;
    insert into app.visits_now (visit_hash, page, views) values (token, p_page, coalesce(p_view, false)::integer)
    on conflict do nothing;
    if coalesce(p_new, false) then
      insert into app.visit_hours as h (hour, visits) values (date_trunc('hour', now()), 1)
      on conflict (hour) do update set visits = h.visits + 1;
      perform app.count_visit('language', p_language);
      perform app.count_visit('source', case when p_source in ('facebook', 'instagram', 'google', 'search', 'social', 'site', 'app')
                                             then p_source else 'direct' end);
      perform app.count_visit('device', case when p_device in ('phone', 'tablet') then p_device else 'computer' end);
    end if;
  elsif seen_views > 500 then
    return false;
  end if;

  if coalesce(p_view, false) then
    insert into app.visit_hours as h (hour, views) values (date_trunc('hour', now()), 1)
    on conflict (hour) do update set views = h.views + 1;
    -- The site has far fewer pages than this, so anything past it is made up.
    perform app.count_visit('page', case
      when exists (select 1 from app.visit_breakdown where day = (now() at time zone 'Europe/London')::date and kind = 'page' and value = p_page)
        or (select count(*) from app.visit_breakdown where day = (now() at time zone 'Europe/London')::date and kind = 'page') < 150
      then p_page else 'other' end);
  end if;
  return true;
end $$;

-- Called as a page closes, so "on the site now" drops at once and a reload doesn't show one person twice.
create or replace function public.leave_visit(p_visit text) returns void
language sql security definer set search_path = public as $$
  delete from app.visits_now where visit_hash = app.sha256_hex(p_visit)
$$;

-- p_days: 1 (today, by the hour), or up to 90 days ending today, by the day. Days are Anglesey's.
create or replace function public.admin_visitor_statistics(p_days integer default 1) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
  days integer := least(greatest(coalesce(p_days, 1), 1), 90);
  first_day date := today - (days - 1);
begin
  perform app.require(public.is_main_admin(), 'Only the main administrator can see visitor statistics');
  return jsonb_build_object(
    'generated_at', now(),
    'today', today,
    'since', (select min(hour) from app.visit_hours),
    'now', (select count(*) from app.visits_now where seen_at > now() - interval '2 minutes'),
    'now_pages', (select coalesce(jsonb_agg(jsonb_build_object('value', page, 'total', n) order by n desc, page), '[]')
                    from (select page, count(*) n from app.visits_now where seen_at > now() - interval '2 minutes'
                           group by page order by n desc, page limit 10) p),
    'periods', (
      select jsonb_object_agg(p.key, jsonb_build_object('visits', t.visits, 'views', t.views))
        from (values ('today', today, today), ('yesterday', today - 1, today - 1),
                     ('week', today - 6, today), ('month', today - 29, today)) p (key, first, last)
       cross join lateral (
         select coalesce(sum(visits), 0) visits, coalesce(sum(views), 0) views from app.visit_hours
          where hour >= p.first::timestamp at time zone 'Europe/London'
            and hour < (p.last + 1)::timestamp at time zone 'Europe/London') t),
    'chart', case when days = 1 then (
      select jsonb_agg(jsonb_build_object('at', to_char(g.h, 'FM00'), 'visits', coalesce(v.visits, 0), 'views', coalesce(v.views, 0)) order by g.h)
        from generate_series(0, 23) g (h)
        left join (select extract(hour from hour at time zone 'Europe/London')::integer h, sum(visits) visits, sum(views) views
                     from app.visit_hours where (hour at time zone 'Europe/London')::date = today group by 1) v on v.h = g.h)
    else (
      select jsonb_agg(jsonb_build_object('at', g.d::date, 'visits', coalesce(v.visits, 0), 'views', coalesce(v.views, 0)) order by g.d)
        from generate_series(first_day::timestamp, today::timestamp, interval '1 day') g (d)
        left join (select (hour at time zone 'Europe/London')::date d, sum(visits) visits, sum(views) views
                     from app.visit_hours group by 1) v on v.d = g.d::date)
    end,
    'breakdown', (
      select coalesce(jsonb_object_agg(kind, rows), '{}') from (
        select kind, jsonb_agg(jsonb_build_object('value', value, 'total', total) order by total desc, value) rows
          from (select kind, value, sum(total) total, row_number() over (partition by kind order by sum(total) desc, value) place
                  from app.visit_breakdown where day between first_day and today group by kind, value) r
         where place <= 15 group by kind) k)
  );
end $$;

revoke execute on function app.first_admin_is_main(), app.count_visit(text, text) from public, anon, authenticated;
revoke execute on function public.is_main_admin(), public.admin_visitor_statistics(integer) from public, anon;
grant execute on function public.is_main_admin(), public.admin_visitor_statistics(integer) to authenticated;
grant execute on function public.record_visit(text, text, text, boolean, boolean, text, text), public.leave_visit(text) to anon, authenticated;

-- Clears finished visits when nobody new arrives to do it, and totals older than two years.
create or replace function app.clear_visits() returns void
language sql security definer set search_path = public as $$
  delete from app.visits_now where seen_at < now() - interval '30 minutes';
  delete from app.visit_hours where hour < now() - interval '2 years';
  delete from app.visit_breakdown where day < (now() - interval '2 years')::date;
$$;
revoke execute on function app.clear_visits() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mon-connect-visits', '*/15 * * * *', 'select app.clear_visits()');
  end if;
end $$;
