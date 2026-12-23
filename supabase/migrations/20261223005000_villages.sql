-- Every Anglesey village and hamlet, filed under the community council area that serves it.
--
--   * Names, Welsh forms and positions: Welsh Government "Standard Welsh Place-names" on DataMapWales
--     (geonode:wg_placenames, Open Government Licence v3.0). Two points in that dataset disagree with
--     its own grid references (Caim and Penrhosllugwy), so those two are placed by grid reference.
--   * Settlements missing from it come from the councils' planning list "Aneddleoedd Môn fesul Cyngor
--     Cymuned", with positions from NaPTAN bus stops (OGL) and the List of Historic Place Names in
--     Wales (© Crown Database Right: RCAHMW, OGL v3.0). Places with no reliable position have none.
--   * The Welsh name is the standard form. The English name uses the everyday spelling where the
--     councils' list differs from it ("Brynteg" for "Bryn-teg").
--   * The community is the official boundary each point sits in; scripts/db-test.mjs checks that.

-- News is filed by the place names in it. Names shared with places elsewhere ("Bethel", "Llantrisant")
-- or with everyday words ("Star") would bring in stories from off the island, so they don't take part.
alter table public.locations add column match_news boolean not null default true;
comment on column public.locations.match_news is 'False when the name is too common to file news by';

insert into public.locations (slug, name_en, name_cy, aliases, kind, on_anglesey, point, parent_id, community_id, match_news)
select v.slug, v.name_en, v.name_cy, v.aliases::text[], 'village', true,
       case when v.lon is not null then extensions.st_setsrid(extensions.st_makepoint(v.lon, v.lat), 4326)::extensions.geography end,
       (select id from public.locations where slug = 'anglesey'), c.id, v.match_news
from (values
  ('aberffraw', 'dothan', 'Dothan', 'Dothan', '{}', -4.4404, 53.2412, false),
  ('aberffraw', 'llangwyfan', 'Llangwyfan', 'Llangwyfan', '{}', -4.493, 53.1944, false),
  ('aberffraw', 'soar', 'Soar', 'Soar', '{}', -4.419, 53.2206, false),
  ('aberffraw', 'tal-y-llyn', 'Tal-y-llyn', 'Tal-y-llyn', '{}', null, null, false),
  ('aberffraw', 'ty-croes', 'Tŷ-croes', 'Tŷ-croes', '{"Ty Croes"}', -4.4757, 53.2233, false),
  ('amlwch', 'bull-bay', 'Bull Bay', 'Porthllechog', '{"Porth Llechog"}', -4.3722, 53.4194, true),
  ('amlwch', 'burwen', 'Burwen', 'Burwen', '{}', -4.39, 53.41, false),
  ('amlwch', 'pentrefelin', 'Pentrefelin', 'Pentrefelin', '{}', -4.3557, 53.406, false),
  ('beaumaris', 'llanfaes', 'Llanfaes', 'Llan-faes', '{}', -4.0956, 53.2793, false),
  ('bodedern', 'llanllibio', 'Llanllibio', 'Llanllibio', '{}', -4.508, 53.305, true),
  ('bodedern', 'pen-llyn', 'Pen-llyn', 'Pen-llyn', '{}', null, null, false),
  ('bodffordd', 'bodffordd', 'Bodffordd', 'Bodffordd', '{}', -4.3628, 53.2619, true),
  ('bodffordd', 'bodwrog', 'Bodwrog', 'Bodwrog', '{}', -4.4005, 53.2715, true),
  ('bodffordd', 'heneglwys', 'Heneglwys', 'Heneglwys', '{}', -4.3641, 53.2593, true),
  ('bodffordd', 'llandrygarn', 'Llandrygarn', 'Llandrygarn', '{}', -4.4152, 53.288, false),
  ('bodffordd', 'llynfaes', 'Llynfaes', 'Llynfaes', '{}', -4.3846, 53.2782, true),
  ('bodffordd', 'trefor', 'Trefor', 'Trefor', '{}', -4.4392, 53.2919, false),
  ('bodffordd', 'tynlon', 'Ty’nlôn', 'Tynlôn', '{"Ty’n Lôn","Glan yr Afon"}', -4.383, 53.2768, false),
  ('bodorgan', 'bethel', 'Bethel', 'Bethel', '{}', -4.4004, 53.2084, false),
  ('bodorgan', 'bodorgan', 'Bodorgan', 'Bodorgan', '{}', -4.41, 53.18, true),
  ('bodorgan', 'hermon', 'Hermon', 'Hermon', '{}', -4.4114, 53.1936, false),
  ('bodorgan', 'llangadwaladr', 'Llangadwaladr', 'Llangadwaladr', '{}', -4.4219, 53.1956, false),
  ('bodorgan', 'trefdraeth', 'Trefdraeth', 'Trefdraeth', '{}', -4.388, 53.205, false),
  ('bryngwran', 'bryngwran', 'Bryngwran', 'Bryngwran', '{}', -4.483, 53.269, true),
  ('bryngwran', 'capel-gwyn', 'Capel Gwyn', 'Capel Gwyn', '{}', -4.4764, 53.2516, false),
  ('bryngwran', 'engedi', 'Engedi', 'Engedi', '{}', -4.4554, 53.2575, false),
  ('bryngwran', 'llechylched', 'Llechylched', 'Llechylched', '{}', -4.4916, 53.2603, true),
  ('cwm-cadnant', 'cichle', 'Cichle', 'Cichle', '{}', -4.156, 53.2338, false),
  ('cwm-cadnant', 'glyn-garth', 'Glyn Garth', 'Glyn Garth', '{}', -4.143, 53.2389, false),
  ('cwm-cadnant', 'llandegfan', 'Llandegfan', 'Llandegfan', '{}', -4.1517, 53.2391, true),
  ('cwm-cadnant', 'llansadwrn', 'Llansadwrn', 'Llansadwrn', '{}', -4.1549, 53.2668, false),
  ('cwm-cadnant', 'old-llandegfan', 'Old Llandegfan', 'Hen Llandegfan', '{"Brynminceg","Hen Bentref Llandegfan"}', -4.1419, 53.2517, true),
  ('cylch-y-garn', 'caerau', 'Caerau', 'Caerau', '{}', null, null, false),
  ('cylch-y-garn', 'cemlyn', 'Cemlyn', 'Cemlyn', '{}', -4.5128, 53.4056, true),
  ('cylch-y-garn', 'llanfairynghornwy', 'Llanfairynghornwy', 'Llanfair-yng-Nghornwy', '{}', -4.5517, 53.3919, true),
  ('cylch-y-garn', 'llanrhuddlad', 'Llanrhuddlad', 'Llanrhuddlad', '{"Llanrhyddlad"}', -4.5087, 53.3733, true),
  ('cylch-y-garn', 'llanrhwydrys', 'Llanrhwydrys', 'Llanrhwydrys', '{}', -4.5274, 53.4088, true),
  ('cylch-y-garn', 'rhydwyn', 'Rhydwyn', 'Rhyd-wyn', '{}', -4.5321, 53.3699, true),
  ('holyhead', 'kingsland', 'Kingsland', 'Kingsland', '{}', -4.6293, 53.3011, false),
  ('holyhead', 'llaingoch', 'Llaingoch', 'Llain-goch', '{}', -4.666, 53.311, true),
  ('holyhead', 'pentre-canol', 'Pentre Canol', 'Pentre Canol', '{"Holyhead Mountain","Mynydd Twr"}', null, null, false),
  ('holyhead', 'pont-hwfa', 'Pont-hwfa', 'Pont-hwfa', '{}', -4.6453, 53.3106, true),
  ('holyhead', 'porthyfelin', 'Porthyfelin', 'Porthyfelin', '{}', -4.6375, 53.3151, true),
  ('llanbadrig', 'llanbadrig', 'Llanbadrig', 'Llanbadrig', '{}', -4.4367, 53.4124, true),
  ('llanbadrig', 'llanlleiana', 'Llanlleiana', 'Llanlleiana', '{}', -4.4391, 53.4178, true),
  ('llanbadrig', 'tregele', 'Tregele', 'Tregele', '{}', -4.474, 53.404, true),
  ('llanddaniel-fab', 'llanddaniel-fab', 'Llanddaniel Fab', 'Llanddaniel-fab', '{"Llanddaniel"}', -4.253, 53.21, true),
  ('llanddaniel-fab', 'llanedwen', 'Llanedwen', 'Llanedwen', '{}', -4.2347, 53.1929, true),
  ('llanddona', 'llanddona', 'Llanddona', 'Llanddona', '{}', -4.133, 53.2969, true),
  ('llanddona', 'llanfihangel-dinsylwy', 'Llanfihangel Dinsylwy', 'Llanfihangel Dinsylwy', '{}', -4.1208, 53.3116, true),
  ('llanddona', 'llaniestyn', 'Llaniestyn', 'Llaniestyn', '{}', -4.1262, 53.2935, false),
  ('llanddyfnan', 'capel-coch', 'Capel Coch', 'Capel Coch', '{}', -4.3136, 53.3155, false),
  ('llanddyfnan', 'hebron', 'Hebron', 'Hebron', '{}', -4.3211, 53.3317, false),
  ('llanddyfnan', 'llanddyfnan', 'Llanddyfnan', 'Llanddyfnan', '{}', -4.3009, 53.2909, true),
  ('llanddyfnan', 'llanffinan', 'Llanffinan', 'Llanffinan', '{}', -4.2574, 53.2542, true),
  ('llanddyfnan', 'llanfihangel-trer-beirdd', 'Llanfihangel Tre’r-beirdd', 'Llanfihangel Tre’r-beirdd', '{"Llanfihangel Tre’r Beirdd"}', -4.3168, 53.3277, true),
  ('llanddyfnan', 'llangwyllog', 'Llangwyllog', 'Llangwyllog', '{}', -4.3453, 53.2823, true),
  ('llanddyfnan', 'maenaddwyn', 'Maenaddwyn', 'Maenaddwyn', '{}', -4.3152, 53.331, true),
  ('llanddyfnan', 'mynydd-bodafon', 'Mynydd Bodafon', 'Mynydd Bodafon', '{}', -4.3018, 53.3414, true),
  ('llanddyfnan', 'talwrn', 'Talwrn', 'Talwrn', '{}', -4.2739, 53.2694, false),
  ('llanddyfnan', 'tregaean', 'Tregaean', 'Tregaean', '{}', -4.3232, 53.2915, true),
  ('llaneilian', 'cerrigman', 'Cerrigmân', 'Cerrigmân', '{"Cerrig Man"}', -4.3294, 53.3961, true),
  ('llaneilian', 'gadfa', 'Gadfa', 'Gadfa', '{}', -4.3157, 53.3838, false),
  ('llaneilian', 'llaneilian', 'Llaneilian', 'Llaneilian', '{}', -4.3006, 53.391, true),
  ('llaneilian', 'llaneuddog', 'Llaneuddog', 'Llaneuddog', '{}', -4.3042, 53.3676, true),
  ('llaneilian', 'nebo', 'Nebo', 'Nebo', '{}', -4.3041, 53.3875, false),
  ('llaneilian', 'pengorffwysfa', 'Pengorffwysfa', 'Pengorffwysfa', '{}', -4.3084, 53.4027, true),
  ('llaneilian', 'penysarn', 'Penysarn', 'Pen-y-sarn', '{}', -4.315, 53.387, false),
  ('llaneugrad', 'llaneugrad', 'Llaneugrad', 'Llaneugrad', '{}', -4.2768, 53.3264, true),
  ('llaneugrad', 'marianglas', 'Marianglas', 'Marian-glas', '{}', -4.2478, 53.3346, true),
  ('llanfachraeth', 'llanfachraeth', 'Llanfachraeth', 'Llanfachraeth', '{}', -4.5389, 53.3157, true),
  ('llanfachraeth', 'llanfigel', 'Llanfigel', 'Llanfigel', '{"Llanfugail"}', -4.5095, 53.3207, true),
  ('llanfaelog', 'bryn-du', 'Bryn Du', 'Bryn-du', '{}', -4.4851, 53.2254, false),
  ('llanfaelog', 'llanfaelog', 'Llanfaelog', 'Llanfaelog', '{}', -4.4934, 53.2357, true),
  ('llanfaelog', 'pencarnisiog', 'Pencarnisiog', 'Pencarnisiog', '{}', -4.4688, 53.2335, true),
  ('llanfaethlu', 'llanfaethlu', 'Llanfaethlu', 'Llanfaethlu', '{}', -4.5462, 53.342, true),
  ('llanfaethlu', 'llanfwrog', 'Llanfwrog', 'Llanfwrog', '{}', -4.5519, 53.3253, false),
  ('llanfair-mathafarn-eithaf', 'brynteg', 'Brynteg', 'Bryn-teg', '{}', -4.2603, 53.3189, false),
  ('llanfair-mathafarn-eithaf', 'llanbedrgoch', 'Llanbedrgoch', 'Llanbedr-goch', '{}', -4.2367, 53.3, true),
  ('llanfair-mathafarn-eithaf', 'llanfair-mathafarn-eithaf', 'Llanfair Mathafarn Eithaf', 'Llanfair Mathafarn Eithaf', '{}', -4.236, 53.3121, true),
  ('llanfair-mathafarn-eithaf', 'red-wharf-bay', 'Red Wharf Bay', 'Traeth Coch', '{}', -4.209, 53.3067, true),
  ('llanfair-mathafarn-eithaf', 'rhos-fawr', 'Rhos-fawr', 'Rhos-fawr', '{"Rhosfawr"}', -4.2564, 53.3211, false),
  ('llanfair-mathafarn-eithaf', 'tynygongl', 'Tynygongl', 'Tyn-y-gongl', '{}', -4.2345, 53.3214, true),
  ('llanfair-yn-neubwll', 'caergeiliog', 'Caergeiliog', 'Caergeiliog', '{}', -4.5345, 53.2747, true),
  ('llanfair-yn-neubwll', 'llanfair-yn-neubwll', 'Llanfair-yn-Neubwll', 'Llanfair-yn-Neubwll', '{"Llanfairyneubwll"}', -4.5323, 53.2603, true),
  ('llanfair-yn-neubwll', 'llanfihangel-yn-nhowyn', 'Llanfihangel-yn-Nhowyn', 'Llanfihangel-yn-Nhowyn', '{"Llanfihangel yn Nhywyn"}', -4.5197, 53.2667, true),
  ('llanfihangel-ysgeifiog', 'gaerwen-station', 'Gaerwen Station', 'Gorsaf Gaerwen', '{}', null, null, false),
  ('llanfihangel-ysgeifiog', 'llanfihangel-ysgeifiog', 'Llanfihangel Ysgeifiog', 'Llanfihangel Ysgeifiog', '{"Llanfihangel Esceifiog"}', -4.2925, 53.2209, true),
  ('llanfihangel-ysgeifiog', 'pentre-berw', 'Pentre Berw', 'Pentre Berw', '{"Holland Arms"}', -4.2918, 53.2272, true),
  ('llangefni', 'rhosmeirch', 'Rhosmeirch', 'Rhos-meirch', '{}', -4.3105, 53.2741, true),
  ('llangoed', 'caim', 'Caim', 'Caim', '{}', -4.0705, 53.3048, false),
  ('llangoed', 'glan-yr-afon', 'Glan-yr-afon', 'Glan-yr-afon', '{"Glanyrafon"}', -4.0934, 53.3048, false),
  ('llangoed', 'llangoed', 'Llangoed', 'Llangoed', '{}', -4.0746, 53.302, true),
  ('llangoed', 'pen-y-marian', 'Pen-y-marian', 'Pen-y-marian', '{}', -4.0823, 53.3066, false),
  ('llangoed', 'penmon', 'Penmon', 'Penmon', '{}', -4.0567, 53.3058, true),
  ('llangristiolus', 'capel-mawr', 'Capel Mawr', 'Capel Mawr', '{}', -4.3735, 53.2188, false),
  ('llangristiolus', 'cerrigceinwen', 'Cerrigceinwen', 'Cerrigceinwen', '{}', -4.3568, 53.2345, true),
  ('llangristiolus', 'llangristiolus', 'Llangristiolus', 'Llangristiolus', '{}', -4.3541, 53.233, true),
  ('llangristiolus', 'paradwys', 'Paradwys', 'Paradwys', '{}', -4.3622, 53.2079, false),
  ('llangristiolus', 'rhostrehwfa', 'Rhostrehwfa', 'Rhostrehwfa', '{}', -4.3405, 53.2467, true),
  ('llanidan', 'llanidan', 'Llanidan', 'Llanidan', '{}', -4.2759, 53.183, true),
  ('llannerch-y-medd', 'bachau', 'Bachau', 'Bachau', '{}', -4.3586, 53.328, true),
  ('llannerch-y-medd', 'carmel', 'Carmel', 'Carmel', '{}', -4.421, 53.3136, false),
  ('llannerch-y-medd', 'coedana', 'Coedana', 'Coedana', '{}', -4.3568, 53.3132, true),
  ('llannerch-y-medd', 'gwredog', 'Gwredog', 'Gwredog', '{}', -4.3975, 53.3511, true),
  ('llannerch-y-medd', 'rhodogeidio', 'Rhodogeidio', 'Rhodogeidio', '{}', -4.405, 53.3466, true),
  ('mechell', 'bodewryd', 'Bodewryd', 'Bodewryd', '{}', -4.42, 53.38, true),
  ('mechell', 'carreglefn', 'Carreglefn', 'Carreg-lefn', '{}', -4.4322, 53.3748, true),
  ('mechell', 'llanfechell', 'Llanfechell', 'Llanfechell', '{}', -4.4556, 53.3916, true),
  ('mechell', 'llanfflewyn', 'Llanfflewyn', 'Llanfflewyn', '{}', -4.4857, 53.3724, true),
  ('mechell', 'mynydd-mechell', 'Mynydd Mechell', 'Mynydd Mechell', '{}', -4.4694, 53.3764, true),
  ('mechell', 'rhosbeirio', 'Rhosbeirio', 'Rhosbeirio', '{}', -4.4155, 53.3939, true),
  ('moelfre', 'brynrefail', 'Brynrefail', 'Brynrefail', '{}', -4.2843, 53.3569, false),
  ('moelfre', 'dulas', 'Dulas', 'Dulas', '{}', -4.3015, 53.3639, false),
  ('moelfre', 'llanallgo', 'Llanallgo', 'Llanallgo', '{}', -4.2557, 53.3413, true),
  ('moelfre', 'penrhosllugwy', 'Penrhosllugwy', 'Penrhosllugwy', '{"Penrhoslligwy","Penrhos Lligwy"}', -4.2861, 53.3553, true),
  ('moelfre', 'rhosllugwy', 'Rhosllugwy', 'Rhosllugwy', '{"Rhos Lligwy"}', -4.2741, 53.3538, true),
  ('penmynydd', 'castellior', 'Castellior', 'Castellior', '{}', -4.1856, 53.2451, false),
  ('penmynydd', 'ceint', 'Ceint', 'Ceint', '{}', -4.2651, 53.2494, false),
  ('penmynydd', 'penmynydd', 'Penmynydd', 'Penmynydd', '{}', -4.2344, 53.2448, true),
  ('penmynydd', 'star', 'Star', 'Star', '{}', -4.2411, 53.2284, false),
  ('pentraeth', 'penygarnedd', 'Penygarnedd', 'Penygarnedd', '{}', -4.1941, 53.2658, false),
  ('pentraeth', 'rhoscefnhir', 'Rhoscefnhir', 'Rhos-cefn-hir', '{}', -4.2146, 53.2638, true),
  ('rhoscolyn', 'four-mile-bridge', 'Four Mile Bridge', 'Pont-rhyd-y-bont', '{"Pontrhydybont","Pont Rhyd y Bont"}', -4.5818, 53.2731, true),
  ('rhoscolyn', 'rhoscolyn', 'Rhoscolyn', 'Rhoscolyn', '{}', -4.6, 53.25, true),
  ('rhosybol', 'capel-parc', 'Capel Parc', 'Capel Parc', '{}', -4.3324, 53.3577, false),
  ('rhosybol', 'llandyfrydog', 'Llandyfrydog', 'Llandyfrydog', '{}', -4.3389, 53.3416, true),
  ('rhosybol', 'penbol', 'Penbol', 'Penbol', '{}', -4.4015, 53.3648, false),
  ('rhosybol', 'penygraigwen', 'Penygraigwen', 'Penygraigwen', '{"Pen-y-graigwen"}', null, null, true),
  ('rhosybol', 'rhosgoch', 'Rhosgoch', 'Rhos-goch', '{}', -4.392, 53.375, false),
  ('rhosybol', 'rhosybol', 'Rhosybol', 'Rhos-y-bol', '{}', -4.368, 53.368, true),
  ('rhosyr', 'dwyran', 'Dwyran', 'Dwyran', '{}', -4.3225, 53.1668, true),
  ('rhosyr', 'llanfair-y-cwmwd', 'Llanfair-y-Cwmwd', 'Llanfair-y-Cwmwd', '{}', -4.3348, 53.1678, false),
  ('rhosyr', 'llangaffo', 'Llangaffo', 'Llangaffo', '{}', -4.3271, 53.1911, true),
  ('rhosyr', 'llangeinwen', 'Llangeinwen', 'Llangeinwen', '{}', -4.3357, 53.1665, true),
  ('rhosyr', 'pen-lon', 'Pen-lon', 'Pen-lon', '{}', -4.3502, 53.1595, false),
  ('trearddur', 'penrhosfeilw', 'Penrhosfeilw', 'Penrhosfeilw', '{}', -4.6632, 53.2927, true),
  ('tref-alaw', 'elim', 'Elim', 'Elim', '{}', -4.4718, 53.335, false),
  ('tref-alaw', 'llanbabo', 'Llanbabo', 'Llanbabo', '{}', -4.4428, 53.3503, true),
  ('tref-alaw', 'llanddeusant', 'Llanddeusant', 'Llanddeusant', '{}', -4.4873, 53.3404, false),
  ('tref-alaw', 'llantrisant', 'Llantrisant', 'Llantrisant', '{}', -4.459, 53.324, false),
  ('tref-alaw', 'llechgynfarwy', 'Llechgynfarwy', 'Llechgynfarwy', '{"Llechcynfarwy"}', -4.4309, 53.3025, true),
  ('tref-alaw', 'pen-y-groes', 'Pen-y-groes', 'Pen-y-groes', '{}', -4.4778, 53.3405, false),
  ('trewalchmai', 'gwalchmai', 'Gwalchmai', 'Gwalchmai', '{"Trewalchmai"}', -4.4167, 53.25, true),
  ('trewalchmai', 'gwalchmai-uchaf', 'Gwalchmai Uchaf', 'Gwalchmai Uchaf', '{}', -4.4112, 53.2538, true),
  ('valley', 'llanynghenedl', 'Llanynghenedl', 'Llanynghenedl', '{}', -4.5305, 53.2985, true)
) v(community, slug, name_en, name_cy, aliases, lon, lat, match_news)
join public.communities c on c.slug = v.community
on conflict (slug) do nothing;

-- As before, leaving out names that are too common to file news by.
create or replace function public.feeds_place_terms() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('term', term, 'community', community)), '[]')
  from (
    select c.name_en as term, c.slug as community from communities c where c.active
    union select c.name_cy, c.slug from communities c where c.active
    union select n.term, c.slug
      from locations l
      cross join lateral (values (l.name_en), (l.name_cy)) n(term)
      left join communities c on c.id = l.community_id and c.active
     where l.on_anglesey and l.active and l.kind <> 'island' and l.match_news
    union select t, null from jsonb_array_elements_text(coalesce(app.setting('feeds.island_terms'), '[]'::jsonb)) t
  ) x
  where char_length(term) >= 3
$$;
