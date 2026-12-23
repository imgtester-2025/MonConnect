-- The Local radio card on the Communities page: a link to MônFM's own player on its website.
-- Nothing is played on this site. Off until an administrator turns it on in Admin → Settings.
insert into public.feature_flags (key, enabled, description) values
  ('module.local_radio', false, 'Local radio link on the Communities page')
on conflict (key) do nothing;
