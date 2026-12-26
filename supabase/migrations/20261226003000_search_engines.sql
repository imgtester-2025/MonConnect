-- Whether Google and other search engines may list the site's public pages (Admin → Settings). It is
-- separate from launching: people can find the site while joining is still by invitation. The site is
-- static, so scripts/site-state.mjs reads this before each deploy.
-- It starts on: the owner asked for the site to be opened to Google (26 Dec 2026).
insert into public.feature_flags (key, enabled, description) values
  ('site.search_engines', true, 'Let Google and other search engines list the public pages')
on conflict (key) do nothing;
