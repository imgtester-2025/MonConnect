-- The site's own social media pages, linked at the bottom of every page (Admin → Settings). An empty
-- address is hidden, so a network appears only once its account exists and its address is filled in.
-- Facebook is the page that already exists; its address is the one Facebook gives for the page.
create or replace function app.check_social_links() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.key = 'social.links' then
    if jsonb_typeof(new.value) <> 'object' then
      raise exception 'The social links must be a list of addresses' using errcode = 'check_violation';
    end if;
    if exists (
      select 1 from jsonb_each(new.value) e
        left join (values ('facebook', 'facebook\.com'), ('instagram', 'instagram\.com'), ('x', '(x|twitter)\.com'),
                          ('linkedin', 'linkedin\.com'), ('tiktok', 'tiktok\.com'), ('youtube', 'youtube\.com')) n (network, domain)
          on n.network = e.key
       where n.network is null or jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > 300
          or (e.value #>> '{}' <> '' and e.value #>> '{}' !~ ('^https://([a-z0-9-]+\.)*' || n.domain || '/[^[:space:]]+$'))
    ) then
      raise exception 'Each social link must be an https address on that network' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger site_settings_social before insert or update on public.site_settings
  for each row execute function app.check_social_links();

insert into public.site_settings (key, value, is_public, description) values
  ('social.links', '{"facebook": "https://www.facebook.com/1481313015071542", "instagram": "", "x": "", "linkedin": "", "tiktok": "", "youtube": ""}', true,
   'The site''s own social media pages (shown at the bottom of every page)')
on conflict (key) do nothing;
