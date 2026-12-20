-- Phase 7 (part 2): live bus positions.
-- Positions come from the Bus Open Data Service through the bus-positions Edge Function; nothing
-- is stored. This migration adds the settings that decide how old a position may be, the map
-- tile source, and the national operator code (NOC) that links a bus to its operator page.

alter table public.transport_operators
  add column noc text unique check (noc is null or noc ~ '^[A-Z0-9]{2,6}$');
comment on column public.transport_operators.noc is 'National Operator Code used by bus data feeds (for example ACYM for Arriva Buses Wales)';
update public.transport_operators set noc = 'ACYM' where name = 'Arriva Buses Wales' and noc is null;

insert into public.site_settings (key, value, is_public, description) values
  ('travel.bus_live_seconds', '120', true, 'A bus position reported within this many seconds is shown as Live'),
  ('travel.bus_max_age_seconds', '300', true, 'Bus positions older than this many seconds are not shown at all'),
  ('map.tile_url', '"https://tile.openstreetmap.org/{z}/{x}/{y}.png"', true, 'Map tiles (Leaflet URL template)'),
  ('map.attribution', '"© OpenStreetMap contributors"', true, 'Credit shown on every map, as the tile provider requires')
on conflict (key) do nothing;
