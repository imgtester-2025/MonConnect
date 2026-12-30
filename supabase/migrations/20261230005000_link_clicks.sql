-- Clicks from the site to a business's own website, booking page or advert, for the main administrator.
--
-- Only daily totals are kept. A click is remembered as a one-way hash for up to an hour so that a second click by the same
-- visitor isn't counted, then deleted, so nothing here can say who clicked.

create table app.link_clicks (
  id bigint generated always as identity primary key,
  day date not null,
  kind text not null check (kind in ('website', 'booking', 'advert')),
  -- One of these while the business or place exists. Its type stays when it goes, so totals by type don't change.
  organisation_id uuid references public.organisations (id) on delete set null,
  place_id uuid references public.places (id) on delete set null,
  category_id uuid references public.categories (id) on delete set null,
  place_type public.place_type,
  total integer not null default 0
);
create unique index link_clicks_organisation_idx on app.link_clicks (organisation_id, day, kind) where organisation_id is not null;
create unique index link_clicks_place_idx on app.link_clicks (place_id, day, kind) where place_id is not null;
create index link_clicks_day_idx on app.link_clicks (day);
create index link_clicks_category_idx on app.link_clicks (category_id);

create table app.link_clicks_recent (
  click_hash text primary key,
  clicked_at timestamptz not null default now()
);
create index link_clicks_recent_at_idx on app.link_clicks_recent (clicked_at);

alter table app.link_clicks enable row level security;
alter table app.link_clicks_recent enable row level security;
revoke all on app.link_clicks, app.link_clicks_recent from public;

-- Adds one to today's total for a business, or for a place that no business has claimed. Staff aren't counted.
create or replace function app.count_link_click(p_kind text, p_organisation uuid, p_place uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
begin
  if exists (select 1 from user_roles where user_id = auth.uid() and role in ('admin', 'moderator')) then
    return false;
  end if;
  if p_organisation is not null then
    insert into app.link_clicks as c (day, kind, organisation_id, category_id, total)
    select today, p_kind, o.id, o.category_id, 1 from organisations o where o.id = p_organisation and o.origin = 'genuine'
    on conflict (organisation_id, day, kind) where organisation_id is not null
    do update set total = c.total + 1, category_id = excluded.category_id;
  else
    insert into app.link_clicks as c (day, kind, place_id, place_type, total)
    select today, p_kind, p.id, p.type, 1 from places p where p.id = p_place and p.origin = 'genuine'
    on conflict (place_id, day, kind) where place_id is not null
    do update set total = c.total + 1, place_type = excluded.place_type;
  end if;
  return found;
end $$;

-- Called as someone follows a link. Anyone can call this, so it counts only links the site really shows, once an hour
-- for each visitor, and never more than a busy site could produce.
create or replace function public.record_link_click(p_kind text, p_item text, p_id uuid, p_visitor text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  org uuid;
  place uuid;
begin
  if coalesce(p_kind, '') not in ('website', 'booking') or coalesce(char_length(p_visitor), 0) not between 16 and 64 then
    return false;
  end if;
  if p_item = 'business' and p_kind = 'website' then
    select id into org from organisations
     where id = p_id and directory_status = 'published' and deleted_at is null and website is not null;
  elsif p_item = 'place' then
    select organisation_id, id into org, place from places
     where id = p_id and active and not hidden and (p_kind = 'booking' or website is not null);
  end if;
  if org is null and place is null then
    return false;
  end if;

  delete from app.link_clicks_recent where clicked_at < now() - interval '1 hour';
  if (select count(*) from app.link_clicks_recent where clicked_at > now() - interval '1 minute') >= 300 then
    return false;
  end if;
  insert into app.link_clicks_recent (click_hash) values (app.sha256_hex(concat_ws('|', p_visitor, p_kind, coalesce(org, place))))
  on conflict do nothing;
  if not found then
    return false;
  end if;
  return app.count_link_click(p_kind, org, place);
end $$;

-- Adverts already count their own clicks. One that leaves the site adds to these totals too; one that opens the
-- business's page here doesn't.
create or replace function app.advert_click_counts() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  org uuid;
begin
  select c.organisation_id into org from advertisements a join advertising_campaigns c on c.id = a.campaign_id
   where a.id = new.advertisement_id and a.destination_url !~ '/(en|cy)/business/?\?slug=';
  if org is not null then
    perform app.count_link_click('advert', org, null);
  end if;
  return null;
end $$;
create trigger ad_events_link_click after insert on public.ad_events
  for each row when (new.kind = 'click' and not new.is_bot) execute function app.advert_click_counts();

-- Clicks over the last p_days days, by type of business and by business. `listed` is how many of that type show a
-- website now, so a type with many listings can be compared fairly with one that has few.
create or replace function public.admin_link_clicks(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
  first_day date := today - (least(greatest(coalesce(p_days, 30), 1), 730) - 1);
begin
  perform app.require(public.is_main_admin(), 'Only the main administrator can see visitor statistics');
  return (
    with clicks as (
      select * from app.link_clicks where day between first_day and today
    ), listed as (
      select category_id, null::place_type place_type, count(*) n from organisations
       where directory_status = 'published' and deleted_at is null and website is not null and origin = 'genuine' group by 1
      union all
      select null, type, count(*) from places
       where active and not hidden and website is not null and organisation_id is null and origin = 'genuine' group by type
    ), types as (
      select c.category_id, c.place_type, sum(c.total) total,
             (select l.n from listed l where l.category_id is not distinct from c.category_id
                 and l.place_type is not distinct from c.place_type) listed
        from clicks c group by 1, 2
    ), links as (
      select c.organisation_id, c.place_id, sum(c.total) total from clicks c
       where num_nonnulls(c.organisation_id, c.place_id) > 0 group by 1, 2 order by total desc, 1, 2 limit 50
    )
    select jsonb_build_object(
      'since', (select min(day) from app.link_clicks),
      'total', (select coalesce(sum(total), 0) from clicks),
      'kinds', (select coalesce(jsonb_object_agg(kind, n), '{}') from (select kind, sum(total) n from clicks group by kind) k),
      'types', (select coalesce(jsonb_agg(jsonb_build_object('name_en', g.name_en, 'name_cy', g.name_cy, 'place_type', t.place_type,
                         'total', t.total, 'listed', coalesce(t.listed, 0)) order by t.total desc, g.name_en, t.place_type), '[]')
                  from types t left join categories g on g.id = t.category_id),
      'businesses', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(o.name, p.name), 'slug', o.slug, 'place_id', l.place_id,
                              'type_en', g.name_en, 'type_cy', g.name_cy, 'place_type', p.type, 'total', l.total)
                              order by l.total desc, coalesce(o.name, p.name)), '[]')
                       from links l left join organisations o on o.id = l.organisation_id left join places p on p.id = l.place_id
                       left join categories g on g.id = o.category_id)
    )
  );
end $$;

revoke execute on function app.count_link_click(text, uuid, uuid), app.advert_click_counts() from public, anon, authenticated;
revoke execute on function public.admin_link_clicks(integer) from public, anon;
grant execute on function public.admin_link_clicks(integer) to authenticated;
grant execute on function public.record_link_click(text, text, uuid, text) to anon, authenticated;

-- As before, with the clicks.
create or replace function app.clear_visits() returns void
language sql security definer set search_path = public as $$
  delete from app.visits_now where seen_at < now() - interval '30 minutes';
  delete from app.visit_hours where hour < now() - interval '2 years';
  delete from app.visit_breakdown where day < (now() - interval '2 years')::date;
  delete from app.link_clicks_recent where clicked_at < now() - interval '1 hour';
  delete from app.link_clicks where day < (now() - interval '2 years')::date;
$$;

-- The privacy notice now mentions these clicks.
update public.site_settings set value = '"2026-12-30"' where key = 'legal.terms_version';
