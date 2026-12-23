-- Radio: a section where people listen to a local station on the site.
-- It starts switched off. An administrator turns it on with the module.radio flag (Admin → Radio or
-- Admin → Settings), and nothing about the station can be read by the public until then.
-- The section starts set up for MônFM. stream_url is left empty on purpose: the player only appears
-- once the station has agreed to it and given its address. Until then the page links to the station's
-- own player.

insert into public.feature_flags (key, enabled, description) values
  ('module.radio', false, 'Radio section with a live player')
on conflict (key) do nothing;

create or replace function app.radio_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where key = 'module.radio'), false)
$$;

create table public.radio_station (
  id smallint primary key default 1 check (id = 1),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  about_en text not null default '' check (char_length(about_en) <= 600),
  about_cy text not null default '' check (char_length(about_cy) <= 600),
  -- The audio itself, not a playlist file or a web page: browsers can't play those in an audio player.
  stream_url text check (char_length(stream_url) <= 500 and stream_url ~* '^https://[^\s<>"@]+$' and stream_url !~* '\.(m3u8?|pls|asx|xspf|html?)([?#]|$)'),
  listen_url text check (char_length(listen_url) <= 500 and listen_url ~* '^https://[^\s<>"]+$'),
  schedule_url text check (char_length(schedule_url) <= 500 and schedule_url ~* '^https://[^\s<>"]+$'),
  website text check (char_length(website) <= 500 and website ~* '^https://[^\s<>"]+$'),
  frequencies text check (char_length(frequencies) <= 80),
  telephone text check (telephone ~ '^[0-9+ ()]{5,20}$'),
  email text check (char_length(email) <= 200 and email ~* '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$'),
  updated_at timestamptz not null default now()
);
comment on table public.radio_station is 'The one station on the Radio page; readable by the public only while module.radio is on';
comment on column public.radio_station.stream_url is 'Direct https address of the live audio, used with the station''s permission; empty means the page links to listen_url instead';

create trigger radio_station_touch before update on public.radio_station for each row execute function app.touch_updated_at();
create trigger radio_station_audit after insert or update or delete on public.radio_station
  for each row execute function app.write_audit();

alter table public.radio_station enable row level security;
create policy radio_station_read on public.radio_station for select using (app.radio_on() or app.is_admin());
create policy radio_station_admin on public.radio_station for update to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.radio_station from anon, authenticated;
grant select on public.radio_station to anon, authenticated;
grant update on public.radio_station to authenticated;

-- Details as published by the station (monfm.co.uk) on 23 December 2026.
insert into public.radio_station (name, about_en, about_cy, listen_url, schedule_url, website, frequencies, telephone, email) values (
  'MônFM',
  'Anglesey''s community radio station, broadcasting in Welsh and English from Llangefni.',
  'Gorsaf radio gymunedol Ynys Môn, yn darlledu yn Gymraeg ac yn Saesneg o Langefni.',
  'https://www.monfm.co.uk/radioplayer/', 'https://monfm.co.uk/radio', 'https://monfm.co.uk/',
  '96.8, 102.1, 102.5 FM', '01248 722224', 'studio@monfm.co.uk'
) on conflict (id) do nothing;
