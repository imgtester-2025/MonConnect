-- Site-wide search: one question answered from every public section, in Welsh or English.
-- Every word typed has to begin a word of the result: its name, what kind of thing it is, or where it is.

-- Text for matching: no accents or apostrophes, single spaces, and a space in front of every word.
create or replace function app.search_fold(p_text text) returns text
language sql stable parallel safe as $$
  select ' ' || trim(regexp_replace(lower(extensions.unaccent(regexp_replace(coalesce(p_text, ''), '[''’‘`´]', '', 'g'))), '[^a-z0-9]+', ' ', 'g'))
$$;

-- The words to look for, without joining words, or the ending of an English plural ("hotels" also finds "hotel").
create or replace function app.search_words(p_query text) returns text[]
language sql stable parallel safe as $$
  with typed as (
    select w, n, w = any ('{a,an,and,at,for,in,near,of,on,the,to,ac,ar,ger,gan,i,o,y,yn,ym,yng,yr}'::text[]) as joining
      from unnest(string_to_array(trim(app.search_fold(left(p_query, 100))), ' ')) with ordinality as x (w, n)
     where w <> ''
  )
  select coalesce(array_agg(case when char_length(w) > 4 then regexp_replace(w, '(ies|s)$', '') else w end order by n), '{}')
    from (select * from typed where not joining or not exists (select 1 from typed where not joining) order by n limit 8) kept
$$;

-- How well something matches: 0 its exact name, 1 its name starts that way, 2 in its name, 3 its kind or
-- whereabouts, 4 only its description. Null when it doesn't match.
create or replace function app.search_rank(p_words text[], p_query text, p_names text[], p_about text, p_description text default null) returns integer
language plpgsql stable parallel safe as $$
declare
  phrase text := app.search_fold(p_query);
  names text := '';
  text_so_far text;
  n text;
  best integer := 2;
begin
  if cardinality(p_words) = 0 then return null; end if;
  foreach n in array p_names loop
    n := app.search_fold(n);
    names := names || n;
    if n = phrase then best := 0; elsif best > 1 and starts_with(n, phrase) then best := 1; end if;
  end loop;
  if best < 2 or not exists (select 1 from unnest(p_words) w where position(' ' || w in names) = 0) then return best; end if;
  text_so_far := names || app.search_fold(p_about);
  if not exists (select 1 from unnest(p_words) w where position(' ' || w in text_so_far) = 0) then return 3; end if;
  if p_description is null then return null; end if;
  text_so_far := text_so_far || app.search_fold(p_description);
  if not exists (select 1 from unnest(p_words) w where position(' ' || w in text_so_far) = 0) then return 4; end if;
  return null;
end $$;

-- What people call each kind of place and event, in both languages. Only searched, never shown.
create or replace function app.search_terms(p_kind text) returns text
language sql immutable parallel safe as $$
  select replace(p_kind, '_', ' ') || ' ' || coalesce(case p_kind
    when 'restaurant' then 'restaurants food meal eat bwyty bwytai bwyd'
    when 'cafe' then 'cafes coffee tea food breakfast lunch eat caffi caffis coffi te bwyd'
    when 'pub' then 'pubs inn bar tafarn tafarndai tafarnau'
    when 'takeaway' then 'takeaways take away food cludfwyd bwyd'
    when 'bar' then 'bars pub'
    when 'ice_cream' then 'ices gelato hufen ia'
    when 'beach' then 'beaches seaside bay traeth traethau'
    when 'castle' then 'castles castell cestyll history'
    when 'historic_site' then 'history ancient heritage monument hanes hanesyddol safle hynafol'
    when 'museum' then 'museums amgueddfa amgueddfeydd'
    when 'gallery' then 'galleries art oriel orielau celf'
    when 'nature_reserve' then 'nature wildlife walk gwarchodfa natur'
    when 'country_park' then 'parks walk parc parciau gwledig'
    when 'viewpoint' then 'viewpoints view golygfan golygfa'
    when 'attraction' then 'attractions things to do atyniad atyniadau'
    when 'park' then 'parks parc parciau'
    when 'garden' then 'gardens gardd gerddi'
    when 'zoo' then 'animals wildlife anifeiliaid parc bywyd gwyllt'
    when 'play_centre' then 'soft play children kids canolfan chwarae plant'
    when 'playground' then 'playgrounds children kids swings cae chwarae plant'
    when 'leisure_centre' then 'sports swimming pool gym canolfan hamdden nofio campfa'
    when 'bowls' then 'bowling green bowlio'
    when 'golf' then 'golff cwrs course'
    when 'football' then 'pel droed clwb club'
    when 'rugby' then 'rygbi clwb club'
    when 'cricket' then 'criced clwb club'
    when 'watersports' then 'water sports sailing surfing kayak hwylio dwr'
    when 'fitness' then 'gym gyms campfa ffitrwydd'
    when 'climbing' then 'wall dringo'
    when 'riding' then 'horse horses stables marchogaeth ceffyl ceffylau'
    when 'motorsport' then 'karting racing moduro'
    when 'skate_park' then 'skateboard sglefrio'
    when 'sports_club' then 'sport clubs clwb chwaraeon'
    when 'cinema_arts' then 'film films theatre sinema theatr celfyddydau'
    when 'hall' then 'halls community centre neuadd neuaddau canolfan gymunedol'
    when 'music' then 'concert gig live cerddoriaeth cyngerdd'
    when 'festival' then 'festivals gwyl gwyliau'
    when 'market' then 'markets fair craft marchnad marchnadoedd ffair'
    when 'sport' then 'sports chwaraeon'
    when 'charity' then 'fundraiser elusen'
    when 'community' then 'cymuned'
    when 'school' then 'schools ysgol'
    when 'culture' then 'welsh diwylliant cymraeg'
    when 'family' then 'children kids teulu plant'
    when 'outdoors' then 'walk walks outdoor awyr agored'
    when 'arts' then 'art film theatre celf celfyddydau ffilm'
    when 'food' then 'drink bwyd diod'
  end, '')
$$;

-- The public can't read the jobs table directly, so this gives only what the jobs board already shows.
-- As there, no total: Adzuna's terms don't allow vacancy counts made from its adverts.
create or replace function app.search_jobs(p_words text[], p_query text, p_limit integer, p_offset integer) returns jsonb
language sql stable security definer set search_path = public as $$
  with hits as (
    select x.*, row_number() over (order by x.score, (x.j).source = 'member' desc, (x.j).posted_at desc, (x.j).id) as rn
      from (select j, app.search_rank(p_words, p_query, array[j.title],
                      concat_ws(' ', j.employer, j.location_text, c.name_en, c.name_cy), j.description) as score
              from jobs j left join communities c on c.id = j.community_id
             where app.job_public(j)) x
     where x.score is not null
  )
  select jsonb_build_object(
    'total', null,
    'more', exists (select 1 from hits where rn > p_offset + p_limit),
    'rows', coalesce((select jsonb_agg(app.job_card(j) order by rn) from hits where rn > p_offset and rn <= p_offset + p_limit), '[]'))
$$;

-- Runs with the visitor's own access, and lists only what each section's page lists to everyone. Without
-- p_section every section is searched; with it, that section alone, for "Show more".
create or replace function public.site_search(
  p_query text, p_section text default null, p_limit integer default 5, p_offset integer default 0
) returns jsonb
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  sections constant text[] := '{towns,eat_drink,visit,sport,events,businesses,freebay,for_sale,jobs}';
  q text := left(trim(coalesce(p_query, '')), 100);
  words text[] := app.search_words(q);
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 50);
  off integer := least(greatest(coalesce(p_offset, 0), 0), 5000);
  result jsonb := '{}';
  found jsonb;
  s text;
begin
  perform app.require(p_section is null or p_section = any (sections), 'Unknown section');
  if char_length(trim(app.search_fold(q))) < 2 then return '{}'; end if;

  foreach s in array sections loop
    continue when p_section is not null and p_section <> s;
    if s = 'towns' then
      -- Towns and villages open their community's page. A community that shares a town's name appears once.
      with named as (
        select l.name_en, l.name_cy, l.aliases, c.slug, app.community_brief(c.id) as community
          from locations l join communities c on c.id = l.community_id
         where l.active and c.active
        union all
        select c.name_en, c.name_cy, '{}', c.slug, app.community_brief(c.id)
          from communities c
         where c.active and not exists (select 1 from locations l where l.active and l.community_id = c.id
                                           and app.search_fold(l.name_en) = app.search_fold(c.name_en))
      ), hits as (
        select n.*, app.search_rank(words, q, array[n.name_en, n.name_cy] || n.aliases, '') as score from named n
      ), numbered as (
        select h.*, row_number() over (order by score, name_en, slug) as rn, count(*) over () as total from hits h where score is not null
      )
      select jsonb_build_object('total', coalesce(max(total), 0), 'rows', coalesce(jsonb_agg(jsonb_build_object(
               'slug', slug, 'name_en', name_en, 'name_cy', name_cy, 'community', community) order by rn)
               filter (where rn > off and rn <= off + lim), '[]'))
        into found from numbered;
    elsif s in ('eat_drink', 'visit', 'sport') then
      with hits as (
        select p.id, p.type, p.name, p.name_cy, p.address, p.community_id, p.origin,
               app.search_rank(words, q, array[p.name, p.name_cy],
                 concat_ws(' ', app.search_terms(p.type::text), array_to_string(p.cuisine, ' '), p.address, c.name_en, c.name_cy),
                 concat_ws(' ', p.summary_en, p.summary_cy)) as score
          from places p left join communities c on c.id = p.community_id
         where p.active and not p.hidden and p.kind::text = s
      ), numbered as (
        select h.*, row_number() over (order by score, name, id) as rn, count(*) over () as total from hits h where score is not null
      )
      select jsonb_build_object('total', coalesce(max(total), 0), 'rows', coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'type', type, 'name', name, 'name_cy', name_cy, 'address', address,
               'community', app.community_brief(community_id), 'origin', origin) order by rn)
               filter (where rn > off and rn <= off + lim), '[]'))
        into found from numbered;
    elsif s = 'events' then
      -- Each event once, at its next date.
      with hits as (
        select e.*, o.occ_start, o.occ_end,
               app.search_rank(words, q, array[e.title_en, e.title_cy],
                 concat_ws(' ', app.search_terms(e.category::text), e.venue_name, e.address, e.organiser_name, c.name_en, c.name_cy),
                 concat_ws(' ', e.summary_en, e.summary_cy)) as score
          from events e
          left join communities c on c.id = e.community_id
          cross join lateral (select * from app.event_occurrences(e.starts_at, e.ends_at, e.recurrence, e.recurrence_until,
                                now(), now() + make_interval(days => app.setting_int('events.max_range_days', 92))) x
                               order by x.occ_start limit 1) o
         where e.moderation = 'published'
      ), numbered as (
        select h.*, row_number() over (order by (score = 4), occ_start, id) as rn, count(*) over () as total from hits h where score is not null
      )
      select jsonb_build_object('total', coalesce(max(total), 0), 'rows', coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'title_en', title_en, 'title_cy', title_cy, 'occ_start', occ_start, 'occ_end', occ_end, 'all_day', all_day,
               'venue_name', venue_name, 'community', app.community_brief(community_id), 'status', status, 'origin', origin) order by rn)
               filter (where rn > off and rn <= off + lim), '[]'))
        into found from numbered;
    elsif s = 'businesses' then
      with hits as (
        select b.id, b.slug, b.name, b.summary, b.origin, b.unclaimed,
               case when k.id is not null then jsonb_build_object('name_en', k.name_en, 'name_cy', k.name_cy) end as category,
               case when l.id is not null then jsonb_build_object('name_en', l.name_en, 'name_cy', l.name_cy) end as locality,
               app.search_rank(words, q, array[b.name],
                 concat_ws(' ', k.name_en, k.name_cy, l.name_en, l.name_cy, b.address_text), concat_ws(' ', b.summary, b.description)) as score
          from organisations b
          left join categories k on k.id = b.category_id
          left join locations l on l.id = b.locality_id
         where b.directory_status = 'published' and b.deleted_at is null
      ), numbered as (
        -- As in the directory: businesses that have joined come before listings made from open data.
        select h.*, row_number() over (order by score, unclaimed, name, id) as rn, count(*) over () as total from hits h where score is not null
      )
      select jsonb_build_object('total', coalesce(max(total), 0), 'rows', coalesce(jsonb_agg(jsonb_build_object(
               'slug', slug, 'name', name, 'summary', summary, 'category', category, 'locality', locality, 'origin', origin) order by rn)
               filter (where rn > off and rn <= off + lim), '[]'))
        into found from numbered;
    elsif s in ('freebay', 'for_sale') then
      with hits as (
        select m.id, m.kind, m.title, m.price_pence, m.price_type, m.status, m.origin, m.published_at,
               jsonb_build_object('name_en', l.name_en, 'name_cy', l.name_cy) as locality,
               app.search_rank(words, q, array[m.title], concat_ws(' ', k.name_en, k.name_cy, l.name_en, l.name_cy), m.description) as score
          from marketplace_listings m
          join categories k on k.id = m.category_id
          join locations l on l.id = m.locality_id
         where m.kind::text = s and m.status in ('published', 'reserved') and m.expires_at > now()
      ), numbered as (
        select h.*, row_number() over (order by (score = 4), published_at desc, id) as rn, count(*) over () as total from hits h where score is not null
      )
      select jsonb_build_object('total', coalesce(max(total), 0), 'rows', coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'kind', kind, 'title', title, 'price_pence', price_pence, 'price_type', price_type, 'status', status,
               'locality', locality, 'origin', origin) order by rn)
               filter (where rn > off and rn <= off + lim), '[]'))
        into found from numbered;
    else
      found := app.search_jobs(words, q, lim, off);
    end if;
    if jsonb_array_length(found -> 'rows') > 0 then result := result || jsonb_build_object(s, found); end if;
  end loop;

  -- Nothing at all: names spelt nearly the same way, to try instead.
  if p_section is null and result = '{}' then
    select jsonb_build_object('suggestions', coalesce(jsonb_agg(name order by score desc, char_length(name), name), '[]')) into result
      from (select name, max(word_similarity(trim(app.search_fold(q)), trim(app.search_fold(name)))) as score
              from (select unnest(array[l.name_en, l.name_cy]) as name from locations l where l.active and l.community_id is not null
                    union all select p.name from places p where p.active and not p.hidden
                    union all select b.name from organisations b where b.directory_status = 'published' and b.deleted_at is null) n
             group by name having max(word_similarity(trim(app.search_fold(q)), trim(app.search_fold(name)))) >= 0.5
             order by score desc, char_length(name), name limit 5) near;
  end if;
  return result;
end $$;
grant execute on function public.site_search(text, text, integer, integer) to anon, authenticated;
