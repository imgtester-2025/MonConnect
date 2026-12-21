-- Place cards also return the place's official references (Cadw, bathing water, Food Standards
-- Agency or OpenStreetMap number). The website uses them to match a place to its photograph in
-- src/lib/content-photos.json: references survive a re-import, unlike the row's id.
create or replace function app.place_card(p public.places) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'type', p.type, 'name', p.name, 'name_cy', p.name_cy,
    'summary_en', p.summary_en, 'summary_cy', p.summary_cy, 'address', p.address, 'postcode', p.postcode,
    'community', app.community_brief(p.community_id), 'cuisine', p.cuisine, 'facilities', p.facilities,
    'hygiene_rating', p.hygiene_rating, 'hygiene_rating_date', p.hygiene_rating_date,
    'free', p.details -> 'free', 'award_en', p.details ->> 'award_en', 'award_cy', p.details ->> 'award_cy',
    'designation', p.details ->> 'designation',
    'lat', extensions.st_y(p.point::extensions.geometry), 'lon', extensions.st_x(p.point::extensions.geometry),
    'origin', p.origin,
    'refs', to_jsonb(array_remove(array[p.datamap_ref, p.fsa_ref, p.osm_ref], null)))
$$;
