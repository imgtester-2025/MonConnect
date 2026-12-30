-- A plain link to Waze's live map, centred on the island, for roads Traffic Wales doesn't cover.
-- Only a link: Waze's terms and cookies rule out embedding it. Administrators can reword it or
-- switch it off in Admin → Travel. The address format is from developers.google.com/waze/deeplinks.
insert into public.travel_links (category, title_en, title_cy, description_en, description_cy, url, sort) values
  ('roads', 'Waze live map', 'Map byw Waze', 'Traffic and incidents reported by drivers. Not an official source.',
   'Traffig a digwyddiadau wedi''u hadrodd gan yrwyr. Nid yw''n ffynhonnell swyddogol.',
   'https://www.waze.com/ul?ll=53.28%2C-4.37&z=10', 30);
