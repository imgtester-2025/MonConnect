-- Terms now say more about deals between members, how the money moves and who is responsible for what.
-- The version is saved with each new member's agreement at sign-up, so it changes with the wording.
update public.site_settings set value = '"2026-12-27.2"' where key = 'legal.terms_version';
