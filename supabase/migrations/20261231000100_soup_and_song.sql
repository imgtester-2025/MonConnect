-- Soup & Song, from the organisers' poster, added at the owner's request (31 December 2026).
-- It goes straight onto What's On. The poster's two personal phone numbers are left out
-- because this repository is public. Nothing is added if the event is already listed.
insert into public.events (title_en, title_cy, summary_en, summary_cy, description, category, starts_at, venue_name, address, community_id,
                           organiser_name, price_text, moderation, published_at, submitted_by, origin)
select 'Soup & Song with Jonathan Davies and Glyn Owens', 'Cawl a Chân gyda Jonathan Davies a Glyn Owens',
       'Doors open at 6.30pm for a 7pm start. Proceeds go to Eisteddfod Môn Bro Parys 2027.',
       'Drysau''n agor am 6.30pm, dechrau am 7pm. Elw at Eisteddfod Môn Bro Parys 2027.',
       E'I gael tocynnau, cysylltwch â''r trefnwyr drwy dudalen Facebook "Eisteddfod Môn Bro Parys 2027", neu holwch yn Siop Cardiau Môn yn Amlwch.\n\nFor tickets, contact the organisers through the "Eisteddfod Môn Bro Parys 2027" Facebook page, or ask at the Môn Cards Shop in Amlwch.',
       'music', timestamp '2027-01-08 19:00' at time zone 'Europe/London', 'Dinorben Arms Hotel', 'Dinorben Square, LL68 9AL',
       (select id from public.communities where slug = 'amlwch'),
       'Eisteddfod Môn Bro Parys 2027', '£15', 'published', now(), null, 'genuine'
 where not exists (
   select 1 from public.events
    where (starts_at at time zone 'Europe/London')::date = date '2027-01-08'
      and moderation in ('published', 'awaiting_approval')
      and (title_en ilike '%soup%song%' or title_cy ilike '%cawl a ch%'));
