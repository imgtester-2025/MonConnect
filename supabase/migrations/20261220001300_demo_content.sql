-- Môn Connect – more demonstration content, so every section of the demo site has something to show.
--
-- Adds fictional, clearly labelled examples for: business prospects (admin), Island Updates,
-- What's On, Eat & Drink, Places to Visit and reviews. Like the rest of the demo data it is:
--   * named "Demo: …" and marked origin = 'demo',
--   * registered in demo_data_registry,
--   * refused by a live database (origin guard triggers),
--   * removed and re-created by Admin → Launch → Reset demo data.
-- No review, rating or record is ever attached to a real place, business or operator.

-- Prospects gain an origin like every other record that can hold demonstration content.
alter table public.business_prospects
  add column origin public.data_origin not null default app.default_origin();
create trigger business_prospects_origin_guard before insert or update of origin on public.business_prospects
  for each row execute function app.guard_record_origin();

-- Fix: "not self" compared two nulls once an author's account was deleted (author_id set null),
-- which blocked deleting any member who had reviewed a place, business or operator.
alter table public.reviews drop constraint review_not_self;
alter table public.reviews add constraint review_not_self check (subject_id is null or subject_id is distinct from author_id);

alter function app.seed_demo_data() rename to seed_demo_charity;
revoke execute on function app.seed_demo_charity() from public, anon, authenticated;

create or replace function app.seed_demo_content() returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare
  n integer := 0;
  rid uuid;
  gwen uuid := (select id from profiles where display_name = 'Demo – Gwen');
  huw uuid := (select id from profiles where display_name = 'Demo – Huw');
  ffion uuid := (select id from profiles where display_name = 'Demo – Ffion');
  rhys uuid := (select id from profiles where display_name = 'Demo – Rhys');
  sioned uuid := (select id from profiles where display_name = 'Demo – Sioned');
  shop uuid := (select id from organisations where name like 'Demo: Siop Enghraifft%' and origin = 'demo');
  shop_owner uuid;
  p_cafe uuid;
  p_pub uuid;
  p_takeaway uuid;
  p_beach uuid;
  p_walk uuid;
  rec record;
  day0 date := (now() at time zone 'Europe/London')::date;
  comm uuid;
begin
  if app.current_environment() <> 'demo' then
    raise exception 'Demonstration data can only be seeded in the demo environment' using errcode = 'insufficient_privilege';
  end if;
  -- Re-runnable: clear this section's own demo rows first.
  delete from reviews where origin = 'demo';
  delete from business_prospects where origin = 'demo';
  delete from community_updates where origin = 'demo';
  delete from events where origin = 'demo';
  delete from places where origin = 'demo';

  -- Business prospects (admin only): one per niche, in different states.
  for rec in
    select * from (values
      ('Demo: Example Takeaway (fictional)', 'hospitality', 'holyhead', 'new', null),
      ('Demo: Example Electrical Services (fictional)', 'electricians', 'llangefni', 'new', null),
      ('Demo: Example Guest House (fictional)', 'accommodation', 'beaumaris', 'contacted', 'Demo note: left a leaflet, owner will call back after the holidays (fictional).'),
      ('Demo: Example Hair Studio (fictional)', 'wellbeing', 'menai-bridge', 'contacted', 'Demo note: interested in the Premium plan (fictional).'),
      ('Demo: Example Farm Shop (fictional)', 'agriculture', 'amlwch', 'not_interested', 'Demo note: not interested this year (fictional).'),
      ('Demo: Example Dog Groomer (fictional)', 'pets', 'rhosneigr', 'new', null),
      ('Demo: Example Builders (fictional)', 'builders', 'llangefni', 'new', null)
    ) as v(name, cat, loc, status, notes)
  loop
    insert into business_prospects (name, category_id, locality_id, address_text, telephone, source, source_ref,
                                    source_licence, status, contact_notes, last_contacted_at, origin)
    values (rec.name, (select id from categories where module = 'businesses' and slug = rec.cat),
            (select id from locations where slug = rec.loc), 'Demo address (fictional)', '01234 567890',
            'manual', 'demo-' || md5(rec.name), 'Demo record (fictional)', rec.status::prospect_status, rec.notes,
            case when rec.status <> 'new' then now() - interval '3 days' end, 'demo')
    returning id into rid;
    perform app.register_demo('business_prospects', rid::text);
    n := n + 1;
  end loop;

  -- Eat & Drink and Places to Visit: fictional places, so the lists and reviews have examples.
  for rec in
    select * from (values
      ('eat_drink', 'cafe', 'Demo: Caffi’r Harbwr (fictional café)', 'Demo place (fictional): a harbourside café used to show how places and reviews look.', 53.3090, -4.6330, 'holyhead', '{"outdoor_seating": true, "wheelchair": true, "dogs": true}'),
      ('eat_drink', 'pub', 'Demo: The Example Arms (fictional pub)', 'Demo place (fictional): a village pub with food.', 53.2650, -4.0930, 'beaumaris', '{"outdoor_seating": true, "dogs": true, "vegetarian": true}'),
      ('eat_drink', 'takeaway', 'Demo: Example Fish & Chips (fictional)', 'Demo place (fictional): a takeaway.', 53.2560, -4.3110, 'llangefni', '{"takeaway": true}'),
      ('visit', 'beach', 'Demo: Example Bay (fictional beach)', 'Demo place (fictional): a sandy beach used to show Places to Visit.', 53.2230, -4.5100, 'llanfaelog', '{"toilets": true, "free_entry": true}'),
      ('visit', 'viewpoint', 'Demo: Example Headland Walk (fictional)', 'Demo place (fictional): a coastal viewpoint.', 53.4120, -4.3410, 'llanbadrig', '{"free_entry": true}')
    ) as v(kind, type, name, summary, lat, lon, comm, facilities)
  loop
    comm := (select id from communities where slug = rec.comm);
    insert into places (kind, type, name, summary_en, summary_cy, address, point, community_id, facilities, origin)
    values (rec.kind::place_kind, rec.type::place_type, rec.name, rec.summary,
            'Lle demo (ffug), i ddangos sut mae''r adran yn edrych.', 'Demo address (fictional)',
            st_setsrid(st_makepoint(rec.lon, rec.lat), 4326)::geography, comm, rec.facilities::jsonb, 'demo')
    returning id into rid;
    perform app.register_demo('places', rid::text);
    n := n + 1;
    case rec.type when 'cafe' then p_cafe := rid; when 'pub' then p_pub := rid; when 'takeaway' then p_takeaway := rid;
                  when 'beach' then p_beach := rid; else p_walk := rid; end case;
  end loop;

  -- Reviews by demo members, of demo places and the demo shop only.
  for rec in
    select * from (values
      ('place', p_cafe, null::uuid, gwen, 'restaurant', 5, '{"food": 5, "service": 5, "atmosphere": 5, "value": 4}', 'Demo review: lovely spot', 'Demo review (fictional): great coffee and a view of the ferries.', 6),
      ('place', p_cafe, null, huw, 'restaurant', 4, '{"food": 4, "service": 4, "value": 4}', 'Demo review: good cake', 'Demo review (fictional): busy at lunchtime but worth the wait.', 12),
      ('place', p_pub, null, ffion, 'pub', 4, '{"drinks": 4, "service": 4, "atmosphere": 5, "value": 3}', 'Demo review: cosy', 'Demo review (fictional): open fire and friendly staff.', 9),
      ('place', p_takeaway, null, rhys, 'restaurant', 3, '{"food": 3, "value": 4}', null, 'Demo review (fictional): decent portions, a long queue on Friday.', 4),
      ('place', p_beach, null, sioned, 'attraction', 5, '{"experience": 5, "facilities": 3, "accessibility": 3}', 'Demo review: beautiful', 'Demo review (fictional): quiet in the morning, parking fills up by noon.', 15),
      ('organisation', null, shop, gwen, 'business', 5, '{"quality": 5, "service": 5, "value": 4}', 'Demo review: helpful', 'Demo review (fictional): wrapped my present for free.', 20)
    ) as v(target, place, org, author, cset, rating, scores, title, body, ago)
  loop
    continue when rec.author is null or (rec.place is null and rec.org is null);
    insert into reviews (author_id, target, place_id, organisation_id, criteria_set, rating, scores, title, body,
                         experience_date, status, visible_at, origin, created_at)
    values (rec.author, rec.target::review_target, rec.place, rec.org, rec.cset, rec.rating, rec.scores::jsonb, rec.title, rec.body,
            day0 - rec.ago, 'published', now() - make_interval(days => rec.ago - 1), 'demo', now() - make_interval(days => rec.ago - 1))
    returning id into rid;
    perform app.register_demo('reviews', rid::text);
    n := n + 1;
    if rec.org = shop then
      shop_owner := (select user_id from organisation_members where organisation_id = shop and member_role = 'owner' limit 1);
      insert into review_responses (review_id, author_id, body)
      values (rid, shop_owner, 'Demo reply (fictional): thank you, see you again soon!');
    end if;
  end loop;

  -- Island Updates: an announcement, news items with a source, a travel alert and one awaiting review.
  for rec in
    select * from (values
      ('announcement', 'Demo: Welcome to the Môn Connect demo', 'Demo: Croeso i ddemo Môn Connect',
       'Everything marked Demo on this site is fictional and is reset regularly.', 'Mae popeth sydd wedi''i farcio''n Demo ar y wefan hon yn ffug ac yn cael ei ailosod yn rheolaidd.',
       null, null, null, 'published', 1, 0),
      ('news', 'Demo: New community garden opens (fictional)', 'Demo: Gardd gymunedol newydd yn agor (ffug)',
       'Demo news item (fictional). Real news shows a headline, a short summary and a link to the source.', null,
       'https://example.com/demo-news-1', 'Demo source (fictional)', 'llangefni', 'published', 0, 1),
      ('news', 'Demo: Beach clean this weekend (fictional)', null,
       'Demo news item (fictional): volunteers wanted for a beach clean.', null,
       'https://example.com/demo-news-2', 'Demo source (fictional)', 'llanfaelog', 'published', 0, 2),
      ('alert', 'Demo: Road closure example (fictional)', 'Demo: Enghraifft o gau ffordd (ffug)',
       'Demo alert (fictional): this is how travel and weather alerts appear.', null,
       null, 'Demo source (fictional)', 'menai-bridge', 'published', 1, 0),
      ('news', 'Demo: Item waiting for a moderator (fictional)', null,
       'Demo item (fictional) held for review, to show the moderation queue.', null,
       'https://example.com/demo-news-3', 'Demo source (fictional)', null, 'pending_review', 0, 0)
    ) as v(kind, title_en, title_cy, summary_en, summary_cy, link, source, comm, status, priority, ago)
  loop
    insert into community_updates (kind, title_en, title_cy, summary_en, summary_cy, body_en, link_url, source_name,
                                   community_id, priority, published_at, ends_at, status, created_by, origin)
    values (rec.kind::update_kind, rec.title_en, rec.title_cy, rec.summary_en, rec.summary_cy,
            case when rec.kind = 'announcement' then 'Demo announcement (fictional). Browse Freebay, For Sale, the business directory, What''s On and the travel centre to see how each part works.' end,
            rec.link, rec.source, (select id from communities where slug = rec.comm), rec.priority,
            now() - make_interval(days => rec.ago), case when rec.kind = 'alert' then now() + interval '14 days' end,
            rec.status::update_status, null, 'demo')
    returning id into rid;
    perform app.register_demo('community_updates', rid::text);
    n := n + 1;
  end loop;

  -- What's On: upcoming events in different categories, one of them weekly.
  for rec in
    select * from (values
      ('Demo: Christmas Market (fictional)', 'Demo: Marchnad Nadolig (ffug)', 'market', 3, '10:00', '15:00', 'none', 'Demo Town Hall (fictional)', 'llangefni', true, null, true),
      ('Demo: Live Music Night (fictional)', null, 'music', 6, '19:30', '22:30', 'none', 'Demo: The Example Arms (fictional)', 'beaumaris', false, 'Demo: £5', false),
      ('Demo: Coast Path Guided Walk (fictional)', 'Demo: Taith Gerdded Llwybr yr Arfordir (ffug)', 'outdoors', 10, '10:00', '13:00', 'none', 'Demo car park (fictional)', 'llanbadrig', true, null, false),
      ('Demo: Weekly Craft Club (fictional)', null, 'arts', 2, '14:00', '16:00', 'weekly', 'Demo community centre (fictional)', 'holyhead', false, 'Demo: £3', false),
      ('Demo: Family Fun Day (fictional)', 'Demo: Diwrnod Hwyl i''r Teulu (ffug)', 'family', 20, '11:00', '16:00', 'none', 'Demo playing field (fictional)', 'menai-bridge', true, null, false)
    ) as v(title_en, title_cy, cat, days, t_start, t_end, recur, venue, comm, free, price, featured)
  loop
    insert into events (title_en, title_cy, summary_en, description, category, starts_at, ends_at, recurrence, recurrence_until,
                        venue_name, address, community_id, organiser_name, is_free, price_text, moderation, featured,
                        submitted_by, published_at, origin)
    values (rec.title_en, rec.title_cy, 'Demo event (fictional), to show how What''s On works.',
            'Demo event (fictional). Nothing here is real.', rec.cat::event_category,
            ((day0 + rec.days) + rec.t_start::time) at time zone 'Europe/London',
            ((day0 + rec.days) + rec.t_end::time) at time zone 'Europe/London',
            rec.recur::event_recurrence, case when rec.recur <> 'none' then day0 + 90 end,
            rec.venue, 'Demo address (fictional)', (select id from communities where slug = rec.comm),
            'Demo organiser (fictional)', rec.free, rec.price, 'published', rec.featured, null, now(), 'demo')
    returning id into rid;
    perform app.register_demo('events', rid::text);
    n := n + 1;
  end loop;

  return n;
end $$;
revoke execute on function app.seed_demo_content() from public, anon, authenticated;

create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
begin
  return app.seed_demo_charity() + app.seed_demo_content();
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;
