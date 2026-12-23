-- The site's Welsh name is Cyswllt Môn. Leaves the setting alone if it has been changed since.
update public.site_settings
set value = '{"en": "Môn Connect", "cy": "Cyswllt Môn"}'
where key = 'brand.name' and value = '{"en": "Môn Connect", "cy": "Môn Connect"}'::jsonb;
