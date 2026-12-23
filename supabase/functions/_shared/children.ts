// Places for children: which of OpenStreetMap's playgrounds are listed and what they're called, and
// play centres and family attractions checked by hand. Pure, and shared with unit tests.
import type { PlaceRow } from "./places.ts";

/**
 * Playgrounds, by OpenStreetMap reference: [English, Welsh], named after the street or village beside
 * them because the map leaves nearly all of them unnamed. One is listed only if it's here. Left out:
 * playgrounds of schools, caravan parks, pubs and the RAF, and any the map doesn't place clearly
 * outside one. Several in one park are listed once.
 */
const playgrounds: Record<string, [string, string]> = {
  "way/1075876171": ["Aberffraw", "Aberffraw"],
  "way/94518371": ["Lon Goch, Amlwch", "Lon Goch, Amlwch"],
  "way/523871447": ["Maes Mona, Amlwch", "Maes Mona, Amlwch"],
  "way/1224807223": ["Ffordd Tanybryn, Amlwch", "Ffordd Tanybryn, Amlwch"],
  "way/1224807549": ["Craig y Don, Amlwch Port", "Craig y Don, Porth Amlwch"],
  "way/1224808719": ["Lôn Wen, Amlwch Port", "Lôn Wen, Porth Amlwch"],
  "way/219020533": ["Beaumaris Pier", "Pier Biwmares"],
  "way/481679031": ["Happy Valley Park, Beaumaris", "Parc Happy Valley, Biwmares"],
  "way/779320207": ["Thomas Close, Beaumaris", "Cadlas Thomas Close, Biwmares"],
  "way/395762852": ["Benllech", "Benllech"],
  "way/1079230050": ["Bodedern", "Bodedern"],
  "way/1226532839": ["Bodffordd", "Bodffordd"],
  "way/1226530004": ["Maes Cynlas, Bryn Du", "Maes Cynlas, Bryn Du"],
  "way/343920228": ["Brynsiencyn", "Brynsiencyn"],
  "way/457423282": ["Caergeiliog", "Caergeiliog"],
  "way/1051317391": ["Cemaes", "Cemaes"],
  "way/517728530": ["Lôn Groes, Gaerwen", "Lôn Groes, Gaerwen"],
  "way/1226556897": ["Gaerwen Uchaf, Gaerwen", "Gaerwen Uchaf, Gaerwen"],
  "way/1214508827": ["Gwalchmai", "Gwalchmai"],
  "way/1226488649": ["Garreglwyd Park, Holyhead", "Parc Garreglwyd, Caergybi"],
  "way/457490299": ["Kingsland Road, Holyhead", "Kingsland Road, Caergybi"],
  "way/458585915": ["Prince of Wales Road, Holyhead", "Prince of Wales Road, Caergybi"],
  "way/458589745": ["London Road, Holyhead", "Ffordd Llundain, Caergybi"],
  "way/458589765": ["Treseifion, Holyhead", "Treseifion, Caergybi"],
  "way/478156960": ["Cae Braenar, Holyhead", "Cae Braenar, Caergybi"],
  "way/478156966": ["Ffordd Beibio, Holyhead", "Ffordd Beibio, Caergybi"],
  "way/380657357": ["Lôn Cae Serri, Llaingoch", "Lôn Cae Serri, Llaingoch"],
  "way/380657359": ["Ffordd Hen Ysgol, Llaingoch", "Ffordd Hen Ysgol, Llaingoch"],
  "way/993082377": ["Llanbedrgoch", "Llanbedrgoch"],
  "node/12058110381": ["Llanddona", "Llanddona"],
  "way/916756826": ["Llandegfan", "Llandegfan"],
  "way/1224810691": ["Llannerch-y-medd park", "Parc Llannerch-y-medd"],
  "way/1224812181": ["Bridge Street, Llannerch-y-medd", "Bridge Street, Llannerch-y-medd"],
  "way/1174860112": ["Llanfachraeth", "Llanfachraeth"],
  "way/1047822283": ["Rhos-y-gad, Llanfairpwll", "Rhos-y-gad, Llanfairpwll"],
  "way/1224806908": ["Llanfechell", "Llanfechell"],
  "node/12061656373": ["Clai Road, Llangefni", "Lôn Clai, Llangefni"],
  "way/1226542337": ["Lon Las, Llangefni", "Lon Las, Llangefni"],
  "way/1224813421": ["Bryn Pandy, Llangefni", "Bryn Pandy, Llangefni"],
  "way/1226542996": ["Bryn Meurig, Llangefni", "Bryn Meurig, Llangefni"],
  "way/1290032515": ["Ffordd Newydd, Llangefni", "Ffordd Newydd, Llangefni"],
  "way/518942976": ["Llangoed", "Llangoed"],
  "way/144587410": ["Llansadwrn", "Llansadwrn"],
  "way/315503275": ["Ffordd Lligwy, Moelfre", "Ffordd Lligwy, Moelfre"],
  "way/310305250": ["Newborough", "Niwbwrch"],
  "way/1070036425": ["Penysarn", "Penysarn"],
  "way/1224812599": ["Rhosmeirch", "Rhosmeirch"],
  "way/367090883": ["Adam's Close, Rhosneigr", "Adam's Close, Rhosneigr"],
  "way/1226545125": ["Rhostrehwfa", "Rhostrehwfa"],
  "way/1224809067": ["Rhosybol", "Rhosybol"],
  "way/1226538965": ["Talwrn", "Talwrn"],
  "way/367319085": ["Lôn Isallt, Trearddur Bay", "Lôn Isallt, Bae Trearddur"],
  "way/1092701968": ["Tregele", "Tregele"],
};

/** The query asks for these one by one. */
export const playgroundsWanted = Object.keys(playgrounds);

export function playgroundNames(ref: string): { name: string; name_cy: string } | null {
  const at = playgrounds[ref];
  return at ? { name: `Playground, ${at[0]}`, name_cy: `Cae chwarae, ${at[1]}` } : null;
}

type FamilyPlace = Omit<PlaceRow, "kind" | "facilities"> & { facilities?: Record<string, boolean>; source_url: string };

/**
 * Play centres and attractions with something for children to do, checked by hand against the page in
 * source_url (December 2026). Positions are the Food Standards Agency's or OpenStreetMap's.
 */
const familyPlaces: FamilyPlace[] = [
  {
    source_ref: "cubs-play-centre", type: "play_centre", name: "Cubs Play Centre", name_cy: "Canolfan Chwarae Cubs",
    address: "Unit 6, Llangefni Trade Park, Industrial Estate Road, Llangefni", postcode: "LL77 7JA", telephone: "01248 719288",
    lat: 53.251831, lon: -4.306165, facilities: { wheelchair: true },
    details: {
      description: "Soft play for children up to 9, with separate baby and toddler areas, a sensory room and a café.",
      description_cy: "Chwarae meddal i blant hyd at 9 oed, gydag ardaloedd ar wahân i fabanod a phlant bach, ystafell synhwyraidd a chaffi.",
    },
    website: "https://www.cubsplaycentre.co.uk/", source_url: "https://www.cubsplaycentre.co.uk/faqs/",
  },
  {
    source_ref: "empire-play-centre", type: "play_centre", name: "Empire Play Centre", name_cy: "Canolfan Chwarae'r Empire",
    address: "39 Stanley Street, Holyhead", postcode: "LL65 1HL", telephone: "01407 762414", lat: 53.3127322, lon: -4.6332323,
    details: {
      description: "Three-level play frame for children under 148 cm tall, with a toddler area, a sensory room and a café.",
      description_cy: "Ffrâm chwarae tair lefel i blant dan 148 cm o daldra, gydag ardal i blant bach, ystafell synhwyraidd a chaffi.",
    },
    website: "https://www.empireplaycentre.co.uk/", source_url: "https://www.empireplaycentre.co.uk/",
  },
  {
    source_ref: "pili-palas", type: "zoo", name: "Pili Palas Nature World", name_cy: "Pili Palas",
    address: "Penmynydd Road, Menai Bridge", postcode: "LL59 5RP", telephone: "01248 712474", lat: 53.2351, lon: -4.1863,
    details: {
      description: "Butterflies, birds, reptiles, meerkats and farm animals, with play areas and a café.",
      description_cy: "Glöynnod byw, adar, ymlusgiaid, meerkats ac anifeiliaid fferm, gydag ardaloedd chwarae a chaffi.",
    },
    website: "https://www.pilipalas.co.uk/", source_url: "https://www.visitwales.com/attraction/zoo-farm-or-aquarium/pili-palas-555271",
  },
  {
    source_ref: "foel-farm-park", type: "attraction", name: "Foel Farm Park", name_cy: "Parc Fferm Foel",
    address: "Brynsiencyn", postcode: "LL61 6TQ", telephone: "01248 430646", lat: 53.163543, lon: -4.278941, facilities: { wheelchair: true, dogs: true },
    details: {
      description: "Working farm where children can meet and feed the animals, with tractor rides, a jumping pillow and a café.",
      description_cy: "Fferm weithiol lle gall plant gwrdd â'r anifeiliaid a'u bwydo, gyda theithiau tractor, clustog neidio a chaffi.",
    },
    website: "https://www.foelfarm.co.uk/", source_url: "https://www.foelfarm.co.uk/",
  },
  {
    source_ref: "anglesey-sea-zoo", type: "zoo", name: "Anglesey Sea Zoo", name_cy: "Sŵ Môr Môn",
    address: "Brynsiencyn", postcode: "LL61 6TQ", telephone: "01248 430411", lat: 53.1638103, lon: -4.2787945,
    details: {
      description: "Aquarium of sea life from around Wales, with a play park and mini golf.",
      description_cy: "Acwariwm o fywyd môr o amgylch Cymru, gyda pharc chwarae a golff mini.",
    },
    website: "https://www.angleseyseazoo.co.uk/", source_url: "https://www.visitwales.com/attraction/zoo-farm-or-aquarium/anglesey-sea-zoo-527331",
  },
  {
    source_ref: "anglesey-model-village", type: "attraction", name: "Anglesey Model Village", name_cy: "Pentref Model Môn",
    address: "Newborough", postcode: "LL61 6RS", telephone: "01248 440477", lat: 53.1615487, lon: -4.3442337, facilities: { wheelchair: true, dogs: true },
    details: {
      description: "Anglesey's landmarks in miniature, set in gardens, with a café.",
      description_cy: "Tirnodau Môn ar raddfa fach, mewn gerddi, gyda chaffi.",
    },
    website: "https://angleseymodelvillage.co.uk/", source_url: "https://visitmidwales.co.uk/showmewales/things-to-do/anglesey-model-village-p1715971",
  },
  {
    source_ref: "anglesey-transport-museum", type: "museum", name: "Anglesey Transport Museum", name_cy: "Tacla Taid",
    address: "Newborough", postcode: "LL61 6TN", telephone: "01248 440344", lat: 53.1737957, lon: -4.3475728,
    details: {
      description: "Cars, motorbikes, military vehicles and tractors, with a play area and a café.",
      description_cy: "Ceir, beiciau modur, cerbydau milwrol a thractorau, gydag ardal chwarae a chaffi.",
    },
    website: "https://www.angleseytransportmuseum.co.uk/", source_url: "https://visitwales.com/attraction/museum/anglesey-transport-museum-tacla-taid-1087904",
  },
  {
    source_ref: "plas-newydd", type: "attraction", name: "Plas Newydd House and Garden", name_cy: "Plas Newydd",
    address: "Llanfairpwll", postcode: "LL61 6DQ", lat: 53.2032, lon: -4.2177,
    details: {
      description: "National Trust house and garden beside the Menai Strait, with a woodland play area and a treehouse.",
      description_cy: "Tŷ a gardd yr Ymddiriedolaeth Genedlaethol ger y Fenai, gydag ardal chwarae yn y coed a thŷ coeden.",
    },
    website: "https://www.nationaltrust.org.uk/visit/wales/plas-newydd-house-and-garden",
    source_url: "https://www.nationaltrust.org.uk/visit/wales/plas-newydd-house-and-garden/family-days-out-at-plas-newydd",
  },
];

export const familyRows = (): PlaceRow[] => familyPlaces.map((p) => ({ ...p, kind: "visit", facilities: { ...p.facilities, children: true } }));
