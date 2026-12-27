-- Learn Welsh: courses, videos, podcasts and dictionaries, and websites on Welsh history.
--
-- Kept by administrators under Admin > Communities > Learn Welsh. Each page was read, or found listed by
-- the organisation named in its description, on checked_at. show_until hides anything with a start date
-- once it has passed. The Welsh is a draft for review.

create table public.welsh_resources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('class', 'online', 'video', 'listen', 'tool', 'family', 'history')),
  cost text not null check (cost in ('free', 'part', 'paid')),
  name_en text not null check (char_length(trim(name_en)) between 2 and 120),
  name_cy text not null check (char_length(trim(name_cy)) between 2 and 120),
  about_en text not null check (char_length(trim(about_en)) between 2 and 300),
  about_cy text not null check (char_length(trim(about_cy)) between 2 and 300),
  url text not null check (url ~* '^https?://[^\s]+$'),
  url_cy text check (url_cy ~* '^https?://[^\s]+$'),
  sort_order integer not null default 100,
  checked_at date not null default current_date,
  show_until date,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
comment on column public.welsh_resources.show_until is 'Last day to show it; null for no end';

create trigger welsh_resources_touch before update on public.welsh_resources for each row execute function app.touch_updated_at();
create trigger welsh_resources_audit after insert or update or delete on public.welsh_resources for each row execute function app.write_audit();

alter table public.welsh_resources enable row level security;
create policy welsh_resources_read on public.welsh_resources for select
  using ((active and (show_until is null or show_until >= current_date)) or app.is_admin());
create policy welsh_resources_admin on public.welsh_resources for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.welsh_resources from anon, authenticated;
grant select on public.welsh_resources to anon, authenticated;
grant insert, update, delete on public.welsh_resources to authenticated;

insert into public.welsh_resources (kind, cost, name_en, name_cy, about_en, about_cy, url, url_cy, sort_order, show_until, checked_at)
select v.kind, v.cost, v.name_en, v.name_cy, v.about_en, v.about_cy, v.url, v.url_cy, v.sort_order, v.show_until::date, '2026-12-27'
from (values
  ('class', 'paid', 'Courses starting in February 2027', 'Cyrsiau sy''n dechrau ym mis Chwefror 2027', 'The programme of new courses from Learn Welsh North West, which covers Anglesey, Gwynedd and Conwy.', 'Rhaglen cyrsiau newydd Dysgu Cymraeg y Gogledd-orllewin, sy''n gwasanaethu Môn, Gwynedd a Chonwy.', 'https://online.flippingbook.com/view/891762651/', null, 10, '2027-02-28'),
  ('class', 'part', 'Learn Welsh North West', 'Dysgu Cymraeg y Gogledd-orllewin', 'Bangor University''s classes for Anglesey, Gwynedd and Conwy, and online, from complete beginner to experienced. The page has the fees, discounts and contact details.', 'Dosbarthiadau Prifysgol Bangor ar gyfer Môn, Gwynedd a Chonwy, ac ar-lein, o ddechreuwyr pur i siaradwyr profiadol. Mae''r ffioedd, y gostyngiadau a''r manylion cyswllt ar y dudalen.', 'https://learnwelsh.cymru/about-us/course-providers/bangor-university/', 'https://www.dysgucymraeg.cymru/amdanom-ni/darparwyr-cyrsiau/prifysgol-bangor/', 20, null),
  ('class', 'free', 'Free lessons for ages 16 to 25', 'Gwersi am ddim i bobl 16 i 25 oed', 'The National Centre for Learning Welsh offers its courses free to anyone aged 16 to 25.', 'Mae''r Ganolfan Dysgu Cymraeg Genedlaethol yn cynnig ei chyrsiau am ddim i unrhyw un 16 i 25 oed.', 'https://learnwelsh.cymru/16-25', null, 30, null),
  ('class', 'paid', 'Nant Gwrtheyrn', 'Nant Gwrtheyrn', 'Five-day courses at the Welsh language centre on the Llŷn coast, from Entry level up. Stay there, or travel each day at a lower price if you live on Anglesey or in Gwynedd.', 'Cyrsiau pum diwrnod yn y ganolfan iaith ar arfordir Llŷn, o lefel Mynediad i fyny. Gallwch aros yno, neu deithio bob dydd am bris is os ydych yn byw ym Môn neu Wynedd.', 'https://nantgwrtheyrn.org/learn', null, 40, null),

  ('online', 'free', 'Learn Welsh taster courses', 'Cyrsiau blasu Dysgu Cymraeg', 'About ten hours of self-study for beginners from the National Centre. There are versions for tourism, shops, farming, care and sport. You need a free account.', 'Tua deg awr o hunanastudio i ddechreuwyr gan y Ganolfan Genedlaethol. Mae fersiynau ar gyfer twristiaeth, siopau, amaeth, gofal a chwaraeon. Bydd angen cyfrif am ddim.', 'https://learnwelsh.cymru/work-welsh/online-courses/', null, 10, null),
  ('online', 'free', 'Croeso: Beginners'' Welsh', 'Croeso: Beginners'' Welsh', 'A four-hour introduction from the Open University: greetings, introducing yourself, numbers and days of the week.', 'Cyflwyniad pedair awr gan y Brifysgol Agored: cyfarch, cyflwyno eich hun, rhifau a dyddiau''r wythnos.', 'https://www.open.edu/openlearn/languages/welsh/croeso-beginners-welsh/content-section-0', null, 20, null),
  ('online', 'part', 'SaySomethingin Welsh', 'SaySomethingin Welsh', 'Learn by listening and speaking, with separate courses for north and south Wales Welsh. You can try it without paying.', 'Dysgu drwy wrando a siarad, gyda chyrsiau ar wahân ar gyfer Cymraeg y gogledd a''r de. Gallwch roi cynnig arno heb dalu.', 'https://www.saysomethingin.com/en/', null, 30, null),
  ('online', 'part', 'Duolingo', 'Duolingo', 'Short daily exercises for beginners, on a phone or computer. Duolingo paused updates to the Welsh course in 2023.', 'Ymarferion byr bob dydd i ddechreuwyr, ar ffôn neu gyfrifiadur. Rhoddodd Duolingo''r gorau am y tro i ddiweddaru''r cwrs Cymraeg yn 2023.', 'https://www.duolingo.com/course/cy/en/Learn-Welsh', null, 40, null),

  ('video', 'free', 'Dysgu Cymraeg - Learn Welsh', 'Dysgu Cymraeg - Learn Welsh', 'The National Centre for Learning Welsh''s own channel, with units from its courses and videos about learning.', 'Sianel y Ganolfan Dysgu Cymraeg Genedlaethol, gydag unedau o''i chyrsiau a fideos am ddysgu.', 'https://www.youtube.com/@DysguCymraegLearnWelsh', null, 10, null),
  ('video', 'free', 'S4C Dysgu Cymraeg', 'S4C Dysgu Cymraeg', 'Short clips for learners, and extracts from programmes, from the Welsh-language broadcaster.', 'Clipiau byr i ddysgwyr, a darnau o raglenni, gan S4C.', 'https://www.youtube.com/@S4CDysguCymraeg', null, 20, null),
  ('video', 'free', 'Learn Welsh Podcast', 'Learn Welsh Podcast', 'Simple words and phrases for complete beginners, with how to say them.', 'Geiriau ac ymadroddion syml i ddechreuwyr pur, a sut i''w dweud.', 'https://www.youtube.com/@LearnWelshPodcast', null, 30, null),
  ('video', 'free', 'Welsh Plus', 'Welsh Plus', 'Pronunciation videos for beginners from Learn Welsh Glamorgan.', 'Fideos ynganu i ddechreuwyr gan Dysgu Cymraeg Morgannwg.', 'https://www.youtube.com/@welshplus', null, 40, null),
  ('video', 'free', 'Doctor Cymraeg', 'Doctor Cymraeg', 'Short, funny videos about Welsh words and how the language works.', 'Fideos byr a doniol am eiriau Cymraeg a sut mae''r iaith yn gweithio.', 'https://www.youtube.com/@DoctorCymraeg', null, 50, null),

  ('listen', 'part', 'Learn Welsh Podcast lessons', 'Gwersi Learn Welsh Podcast', 'Short audio and video lessons for beginners and people coming back to Welsh, with notes. Some lessons are for members.', 'Gwersi sain a fideo byr i ddechreuwyr a phobl sy''n dychwelyd at y Gymraeg, gyda nodiadau. Mae rhai gwersi i aelodau.', 'https://www.learnwelshpodcast.co.uk/', null, 10, null),
  ('listen', 'free', 'Podcasts from Learn Welsh', 'Podlediadau Dysgu Cymraeg', 'The National Centre''s page of podcasts, blogs and video stories for learners.', 'Tudalen y Ganolfan Genedlaethol o bodlediadau, blogiau a straeon fideo i ddysgwyr.', 'https://www.learnwelsh.cymru/learning/welsh-online/', null, 20, null),

  ('tool', 'free', 'Geiriadur Bangor', 'Geiriadur Bangor', 'Bangor University''s dictionary, Welsh to English and back. Also a phone app, Ap Geiriaduron.', 'Geiriadur Prifysgol Bangor, o''r Gymraeg i''r Saesneg ac yn ôl. Hefyd yn ap ffôn, Ap Geiriaduron.', 'https://geiriadur.bangor.ac.uk/?locale=en', 'https://geiriadur.bangor.ac.uk/', 10, null),
  ('tool', 'free', 'Geiriadur yr Academi', 'Geiriadur yr Academi', 'An English to Welsh dictionary, with whole phrases as examples.', 'Geiriadur Saesneg-Cymraeg ar-lein, gydag ymadroddion cyfan yn enghreifftiau.', 'https://geiriaduracademi.org/?lang=en', 'https://geiriaduracademi.org/', 20, null),
  ('tool', 'free', 'Geiriadur Prifysgol Cymru', 'Geiriadur Prifysgol Cymru', 'The standard historical dictionary of Welsh, showing where each word came from. Best once you know some Welsh.', 'Geiriadur hanesyddol safonol y Gymraeg, sy''n dangos tarddiad pob gair. Gorau pan fydd gennych rywfaint o Gymraeg.', 'https://geiriadur.ac.uk/gpc/gpc.html', null, 30, null),

  ('family', 'free', 'Clwb Cwtsh', 'Clwb Cwtsh', 'An eight-week taster of Welsh to use at home, for parents, carers and parents-to-be. No Welsh needed. Run by Mudiad Meithrin.', 'Cwrs blasu wyth wythnos o Gymraeg i''w ddefnyddio gartref, i rieni, gofalwyr a darpar rieni. Does dim angen Cymraeg. Dan ofal Mudiad Meithrin.', 'https://meithrin.cymru/clwb-cwtsh-give-welsh-a-go/?lang=en', null, 10, null),

  ('history', 'free', 'Cadw''s Wales history map', 'Map hanes Cymru gan Cadw', 'More than 50 historic sites in twelve themed trails, including Roman Wales, the princes of Gwynedd and Owain Glyndŵr.', 'Mwy na 50 o safleoedd hanesyddol mewn deuddeg llwybr, gan gynnwys Cymru''r Rhufeiniaid, tywysogion Gwynedd ac Owain Glyndŵr.', 'https://cadw.gov.wales/visit/best-history/wales-history-map', null, 10, null),
  ('history', 'free', 'Welsh history and its sources', 'Welsh history and its sources', 'A free 25-hour course from the Open University, with documents, pictures, sound and film.', 'Cwrs 25 awr am ddim gan y Brifysgol Agored, gyda dogfennau, lluniau, sain a ffilm.', 'https://www.open.edu/openlearn/history-the-arts/history/welsh-history-and-its-sources/content-section-0', null, 20, null)
) as v (kind, cost, name_en, name_cy, about_en, about_cy, url, url_cy, sort_order, show_until);
