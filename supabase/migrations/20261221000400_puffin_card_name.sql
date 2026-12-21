-- Renames the discount card from Puffin Pass / Pâs Pâl to Puffin Card / Cerdyn Pâl (Brian, 21 Dec 2026).
-- Table, function and setting names keep "pass" so links, scanner tokens and code stay stable;
-- only text people see changes. Card numbers now start PC (none had been printed).

alter table public.passes drop constraint passes_card_number_check;
update public.passes set card_number = 'PC' || substr(card_number, 3) where card_number like 'PP %';
alter table public.passes add constraint passes_card_number_check check (card_number ~ '^PC [0-9]{4} [0-9]{4}$');

update public.site_settings set description = replace(description, 'Puffin Pass', 'Puffin Card')
 where description like '%Puffin Pass%';
update public.organisations set summary = replace(summary, 'Puffin Pass', 'Puffin Card')
 where origin = 'demo' and summary like '%Puffin Pass%';
update public.support_threads set subject = replace(subject, 'Puffin Pass', 'Puffin Card')
 where origin = 'demo' and subject like '%Puffin Pass%';
update public.support_messages set body = replace(body, 'Puffin Pass', 'Puffin Card')
 where origin = 'demo' and body like '%Puffin Pass%';

create or replace function app.check_pass_option() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from unnest(new.categories) c where c not in (select code from public.pass_categories)) then
    raise exception 'Unknown Puffin Card category' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create or replace function app.issue_pass(p_order uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  o pass_orders;
  pid uuid;
  num text;
begin
  select * into o from pass_orders where id = p_order for update;
  select id into pid from passes where order_id = p_order;
  if pid is not null then return pid; end if;
  loop
    num := 'PC ' || lpad((floor(random() * 10000))::int::text, 4, '0') || ' ' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from passes where card_number = num);
  end loop;
  insert into passes (user_id, order_id, card_number, verify_token, categories, design_code, name_on_card,
                      valid_from, valid_until, origin)
  values (o.user_id, o.id, num, encode(extensions.gen_random_bytes(16), 'hex'), o.categories, o.design_code,
          o.name_on_card, current_date,
          (current_date + make_interval(months => app.setting_int('pass.valid_months', 12)))::date, o.origin)
  returning id into pid;
  return pid;
end $$;

create or replace function public.pass_create_order(
  p_option text, p_design text, p_name text, p_line1 text, p_line2 text, p_town text, p_postcode text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  opt pass_options;
  pc text := app.normalise_postcode(p_postcode);
  oid uuid;
begin
  perform app.require(auth.uid() is not null, 'Please sign in first');
  perform app.require(app.pass_ordering_mode() <> 'closed', 'Puffin Card orders are not open yet');
  select * into opt from pass_options where code = p_option and active;
  perform app.require(opt.code is not null, 'That card option is not available');
  perform app.require(app.pass_ordering_mode() = 'demo' or opt.amount_pence is not null, 'That card option has no price yet');
  perform app.require(exists (select 1 from pass_designs where code = p_design and active), 'That card design is not available');
  perform app.require(char_length(trim(coalesce(p_name, ''))) between 2 and 26, 'The name on the card must be 2 to 26 characters');
  perform app.require(pc ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$', 'Please enter a full UK postcode');
  perform app.require((select count(*) from pass_orders where user_id = auth.uid() and status = 'awaiting_payment')
                      < app.setting_int('pass.max_open_orders', 3), 'You already have unpaid card orders. Finish or cancel one first.');
  insert into pass_orders (user_id, option_code, categories, design_code, name_on_card, address_line1, address_line2,
                           town, postcode, amount_pence)
  values (auth.uid(), opt.code, opt.categories, p_design, trim(p_name), trim(p_line1), nullif(trim(coalesce(p_line2, '')), ''),
          trim(p_town), pc, case when app.pass_ordering_mode() = 'demo' then 0 else opt.amount_pence end)
  returning id into oid;
  return oid;
end $$;

create or replace function app.seed_demo_pass() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer := 0;
  org record;
  uid uuid;
  oid uuid;
  rid uuid;
  offers constant text[][] := array[
    ['Caffi Ffug', 'shopping_dining', 'Demo: 10% off food', 'Fictional example offer. Weekdays only.'],
    ['Caffi Ffug', 'drinks', 'Demo: Free hot drink with any breakfast', 'Fictional example offer.'],
    ['Siop Enghraifft', 'shopping_dining', 'Demo: 10% off when you spend £20', 'Fictional example offer.'],
    ['Example Inn', 'drinks', 'Demo: £1 off your first drink', 'Fictional example offer. One per visit.'],
    ['Example Inn', 'shopping_dining', 'Demo: Free dessert with any main', 'Fictional example offer. Sunday to Thursday.'],
    ['Example Farm Park', 'places_to_visit', 'Demo: 2 for 1 entry', 'Fictional example offer. School holidays excluded.']
  ];
begin
  -- Cards made by staff trying the demo are cleared on every reset too.
  delete from pass_orders where origin = 'demo';
  -- Two more fictional, published businesses so every card category has an example offer.
  insert into organisations (name, category_id, locality_id, summary, directory_status, published_at, origin)
  values ('Demo: Example Inn (fictional pub)', (select id from categories where module = 'eat_drink' and slug = 'pubs'),
          (select id from locations where slug = 'beaumaris'), 'Demo business (fictional): a pub used to show Puffin Card offers.',
          'published', now() - interval '5 days', 'demo'),
         ('Demo: Example Farm Park (fictional)', null, (select id from locations where slug = 'llangefni'),
          'Demo business (fictional): a day out used to show Puffin Card offers.', 'published', now() - interval '5 days', 'demo');
  for i in 1 .. array_length(offers, 1) loop
    select id into org from organisations where origin = 'demo' and name like '%' || offers[i][1] || '%' limit 1;
    continue when org.id is null;
    insert into pass_offers (organisation_id, category_code, title, details, origin)
    values (org.id, offers[i][2], offers[i][3], offers[i][4], 'demo') returning id into rid;
    perform app.register_demo('pass_offers', rid::text);
    n := n + 1;
  end loop;
  select p.id into uid from profiles p
   where p.display_name = 'Demo – Gwen' and p.id::text in (select record_id from demo_data_registry where table_name = 'auth.users')
   limit 1;
  if uid is not null then
    insert into pass_orders (user_id, option_code, categories, design_code, name_on_card, address_line1, town, postcode,
                             amount_pence, status, paid_at, origin)
    values (uid, 'everything', '{shopping_dining,drinks,places_to_visit}', 'puffin_island', 'Demo Gwen',
            '1 Demo Street (fictional)', 'Llangefni', 'LL77 7ZZ', 0, 'paid', now(), 'demo')
    returning id into oid;
    perform app.register_demo('pass_orders', oid::text);
    perform app.issue_pass(oid);
    n := n + 1;
  end if;
  return n;
end $$;

create or replace function app.seed_demo_support() returns integer
language plpgsql security definer set search_path = public as $$
declare
  gwen uuid := (select id from profiles where display_name = 'Demo – Gwen');
  huw uuid := (select id from profiles where display_name = 'Demo – Huw');
  t1 uuid;
  t2 uuid;
  mid uuid;
begin
  delete from support_threads where origin = 'demo';
  if gwen is null or huw is null then return 0; end if;
  insert into support_threads (member_id, subject, last_message_at, member_read_at, staff_read_at, origin)
  values (gwen, 'Demo: Changing the name on my Puffin Card', now() - interval '1 day', now() - interval '1 day',
          now() - interval '20 hours', 'demo') returning id into t1;
  perform app.register_demo('support_threads', t1::text);
  insert into support_messages (thread_id, sender_id, from_staff, body, created_at, origin) values
    (t1, gwen, false, 'Demo message: I spelt my surname wrong on my Puffin Card order. Can it be changed before it''s printed?',
     now() - interval '1 day', 'demo'),
    (t1, null, true, 'Demo reply: No problem, we''ve corrected it. Your card will be posted this week.',
     now() - interval '20 hours', 'demo');
  for mid in select id from support_messages where thread_id = t1 loop
    perform app.register_demo('support_messages', mid::text);
  end loop;
  insert into support_threads (member_id, subject, last_message_at, member_read_at, origin)
  values (huw, 'Demo: Question about a Freebay listing', now() - interval '3 hours', now() - interval '3 hours', 'demo')
  returning id into t2;
  perform app.register_demo('support_threads', t2::text);
  insert into support_messages (thread_id, sender_id, from_staff, body, created_at, origin)
  values (t2, huw, false, 'Demo message: How long does a Freebay listing stay up before I need to renew it?',
          now() - interval '3 hours', 'demo') returning id into mid;
  perform app.register_demo('support_messages', mid::text);
  return 2;
end $$;
