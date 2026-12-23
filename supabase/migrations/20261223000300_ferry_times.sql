-- Travel: Holyhead ferry times.
-- ferry_sailings holds scheduled times only, each with the dates it runs, copied from the operator's
-- published timetable by an administrator. Nothing here is live: neither operator offers a licensed
-- feed, so the page links to each operator's own live updates (transport_operators.status_url).
-- An operator whose times may not be reused has no rows, and the page shows only its link.

create type public.ferry_direction as enum ('from_holyhead', 'to_holyhead');

create table public.ferry_sailings (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references public.transport_operators (id) on delete cascade,
  direction public.ferry_direction not null,
  departs time not null,
  -- An arrival earlier than the departure is on the next day.
  arrives time not null check (arrives <> departs),
  first_date date not null,
  last_date date check (last_date is null or last_date >= first_date),
  checked_on date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (operator_id, direction, departs, first_date)
);
comment on column public.ferry_sailings.checked_on is 'When these times were last compared with the operator''s timetable; old checks stop being shown (travel.ferry_check_days)';
create trigger ferry_sailings_touch before update on public.ferry_sailings for each row execute function app.touch_updated_at();
create trigger ferry_sailings_audit after insert or update or delete on public.ferry_sailings
  for each row execute function app.write_audit();
alter table public.ferry_sailings enable row level security;
create policy ferry_sailings_read on public.ferry_sailings for select using (true);
create policy ferry_sailings_admin on public.ferry_sailings for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.ferry_sailings from anon, authenticated;
grant select on public.ferry_sailings to anon, authenticated;
grant insert, update, delete on public.ferry_sailings to authenticated;

alter table public.transport_operators
  add column status_url text check (status_url is null or status_url ~* '^https://[^\s<>"]+$');
comment on column public.transport_operators.status_url is 'The operator''s own page of live service updates';
update public.transport_operators set status_url = 'https://www.stenaline.co.uk/customer-service/latest-sailing-updates/holyhead-dublin' where name = 'Stena Line';
update public.transport_operators set status_url = 'https://www.irishferries.com/uk-en/sailing-updates/dublin-holyhead' where name = 'Irish Ferries';

insert into public.site_settings (key, value, is_public, description) values
  ('travel.ferry_check_days', '45', true, 'Ferry times last checked more than this many days ago are not shown')
on conflict (key) do nothing;

-- Irish Ferries' published timetable, checked 23 December 2026: the last sailings on 24 December are
-- 16:00 from Holyhead and 10:15 from Dublin, nothing sails on 25 or 26 December, and new times start
-- on 5 January 2027.
insert into public.ferry_sailings (operator_id, direction, departs, arrives, first_date, last_date, checked_on)
select o.id, s.direction::public.ferry_direction, s.departs::time, s.arrives::time, s.first_date::date, s.last_date::date, date '2026-12-23'
from public.transport_operators o
cross join (values
  ('from_holyhead', '04:00', '07:30', '2026-12-23', '2026-12-24'),
  ('from_holyhead', '10:00', '13:30', '2026-12-23', '2026-12-24'),
  ('from_holyhead', '16:00', '19:30', '2026-12-23', '2026-12-24'),
  ('from_holyhead', '22:15', '02:00', '2026-12-23', '2026-12-23'),
  ('to_holyhead', '04:30', '08:00', '2026-12-23', '2026-12-24'),
  ('to_holyhead', '10:15', '13:45', '2026-12-23', '2026-12-24'),
  ('to_holyhead', '16:30', '20:00', '2026-12-23', '2026-12-23'),
  ('to_holyhead', '22:30', '02:00', '2026-12-23', '2026-12-23'),
  ('from_holyhead', '04:00', '07:30', '2026-12-27', '2027-01-04'),
  ('from_holyhead', '10:00', '13:30', '2026-12-27', '2027-01-04'),
  ('from_holyhead', '16:00', '19:30', '2026-12-27', '2027-01-04'),
  ('from_holyhead', '22:15', '02:00', '2026-12-27', '2027-01-04'),
  ('to_holyhead', '04:30', '08:00', '2026-12-27', '2027-01-04'),
  ('to_holyhead', '10:15', '13:45', '2026-12-27', '2027-01-04'),
  ('to_holyhead', '16:30', '20:00', '2026-12-27', '2027-01-04'),
  ('to_holyhead', '22:30', '02:00', '2026-12-27', '2027-01-04'),
  ('from_holyhead', '02:10', '05:35', '2027-01-05', null),
  ('from_holyhead', '08:00', '11:30', '2027-01-05', null),
  ('from_holyhead', '14:20', '17:40', '2027-01-05', null),
  ('from_holyhead', '20:00', '23:30', '2027-01-05', null),
  ('to_holyhead', '01:45', '05:15', '2027-01-05', null),
  ('to_holyhead', '08:15', '11:45', '2027-01-05', null),
  ('to_holyhead', '14:00', '17:45', '2027-01-05', null),
  ('to_holyhead', '20:10', '23:40', '2027-01-05', null)
) as s (direction, departs, arrives, first_date, last_date)
where o.name = 'Irish Ferries'
on conflict do nothing;
