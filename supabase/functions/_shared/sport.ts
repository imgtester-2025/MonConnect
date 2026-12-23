// Sports and leisure venues: which OpenStreetMap entries belong in the section, and the
// venues OpenStreetMap lacks or lists without details. Pure, and shared with unit tests.
import type { PlaceRow, PlaceType } from "./places.ts";

/** OpenStreetMap filters for the section; places.ts adds them to its own query. */
export const sportQuery = `
  nwr["leisure"~"^(sports_centre|golf_course|fitness_centre|pitch|marina|track)$"]["name"](area.a);
  nwr["club"="sport"]["name"](area.a);
  nwr["sport"="karting"]["name"](area.a);
  nwr["shop"="water_sports"]["name"](area.a);
  nwr["amenity"~"^(cinema|arts_centre|community_centre)$"]["name"](area.a);`;

/**
 * Corrections, by OpenStreetMap reference. `null` leaves an entry out: it's on a closed site
 * (RAF Valley), isn't a venue, or is a second entry for a venue already listed.
 */
const corrections: Record<string, null | { type?: PlaceType; name?: string; name_cy?: string; website?: string }> = {
  // RAF Valley, not open to the public.
  "way/270248412": null, "way/270408146": null, "way/1317850814": null,
  // Offices, a scout hut, a games court beside Amlwch Leisure Centre, and Gwalchmai's pitch (the club is listed).
  "node/1095011446": null, "way/94411639": null, "way/495566258": null, "way/89370213": null, "way/1084102352": null,
  // Entered without a name. Identified from their location and the pages named here.
  "way/367141142": {
    type: "bowls", name: "Rhosneigr Tennis and Bowling Club", name_cy: "Clwb Tennis a Bowlio Rhosneigr",
    website: "https://clubspark.lta.org.uk/RhosneigrSportsClub",
  },
  "way/367319084": { type: "bowls", name: "Trearddur Bay Bowling Green", name_cy: "Lawnt Fowlio Bae Trearddur" },
  "way/256711036": { type: "skate_park", name: "Holyhead Skate Park", name_cy: "Parc Sglefrio Caergybi" },
  "way/779320208": { type: "skate_park", name: "Beaumaris Skate Park", name_cy: "Parc Sglefrio Biwmares" },
  "way/1231393030": { type: "skate_park", name: "Menai Bridge Skate Park", name_cy: "Parc Sglefrio Porthaethwy" },
  // Entered in one language.
  "way/94417324": { name: "Plas Arthur Leisure Centre", name_cy: "Canolfan Hamdden Plas Arthur" },
  "way/916756827": { name: "Llandegfan Parish Hall", name_cy: "Neuadd y Plwyf Llandegfan" },
  "way/88743155": { name: "Bull Bay Golf Club", name_cy: "Clwb Golff Porth Llechog" },
  "way/517910904": { name: "Aberffraw Football Club", name_cy: "Clwb Pêl-droed Aberffraw" },
  "way/1377199828": { name: "Gwalchmai Football Club", name_cy: "CPD Gwalchmai" },
  "way/35272553": { name: "Maes Eilian football ground", name_cy: "Cae pêl-droed Maes Eilian" },
  "way/47370176": { name: "Pentraeth Memorial Hall", name_cy: "Neuadd Goffa Pentraeth" },
  "node/10062385382": { website: "https://royalangleseyyc.org.uk/" },
};

/** Unnamed entries that have a correction: the query asks for them one by one. */
export const sportWanted = Object.entries(corrections).filter(([, c]) => c?.type).map(([ref]) => ref);

const bySport: Record<string, PlaceType> = {
  bowls: "bowls", soccer: "football", football: "football", rugby_union: "rugby", cricket: "cricket", golf: "golf",
  climbing: "climbing", sailing: "watersports", karting: "motorsport", motor: "motorsport", skateboard: "skate_park",
};

export function sportType(ref: string, t: Record<string, string>): PlaceType | null {
  const fix = corrections[ref];
  if (fix === null) return null;
  if (fix?.type) return fix.type;
  if (t.amenity === "cinema" || t.amenity === "arts_centre") return "cinema_arts";
  if (t.amenity === "community_centre") return "hall";
  if (t.shop === "water_sports" || t.leisure === "marina") return "watersports";
  if (t.leisure === "golf_course") return "golf";
  if (t.leisure === "fitness_centre") return "fitness";
  const sports = (t.sport ?? "").split(/[;,]/).map((s) => s.trim());
  // A building with several sports is a leisure centre; one sport says what the venue is.
  const only = bySport[sports[0]] && (sports.length === 1 || sports.every((s) => bySport[s] === bySport[sports[0]])) ? bySport[sports[0]] : null;
  if (t.leisure === "sports_centre") return only ?? "leisure_centre";
  if (t.leisure === "pitch" || t.leisure === "track" || t.club === "sport" || t.sport === "karting") return only;
  return null;
}

/** The section shows English and Welsh names, where most of the map has whichever is on the sign. */
export function sportNames(ref: string, t: Record<string, string>): { name?: string; name_cy: string | null; website?: string } {
  const fix = corrections[ref];
  const name = fix?.name ?? t["name:en"] ?? t.name;
  const cy = fix?.name_cy ?? t["name:cy"] ?? (t["name:en"] ? t.name : null);
  return { name, name_cy: cy && cy !== name ? cy : null, website: fix?.website };
}

const metresApart = (a: PlaceRow, b: PlaceRow) =>
  Math.hypot((a.lat - b.lat) * 111_000, (a.lon - b.lon) * 111_000 * Math.cos((a.lat * Math.PI) / 180));
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const filled = (r: PlaceRow) => [r.website, r.postcode, r.telephone, r.name_cy, r.opening_hours].filter(Boolean).length;

/** One entry per venue: mappers often draw each pitch, green or building of a club separately. */
export function mergeSport(rows: PlaceRow[]): PlaceRow[] {
  const kept: PlaceRow[] = [];
  for (const r of rows) {
    const at = r.kind !== "sport" ? -1 : kept.findIndex((k) => {
      if (k.kind !== "sport" || metresApart(k, r) > 400) return false;
      const [a, b] = [key(k.name), key(r.name)];
      return a === b || a.includes(b) || b.includes(a);
    });
    if (at < 0) kept.push(r);
    else if (filled(r) > filled(kept[at])) kept[at] = r;
  }
  return kept;
}

const council = "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres";
type Venue = Pick<PlaceRow, "source_ref" | "type" | "name" | "lat" | "lon"> &
  Partial<Pick<PlaceRow, "name_cy" | "address" | "telephone" | "website" | "postcode" | "facilities">> & { source_url: string };

/**
 * Venues checked by hand against the page in source_url (December 2026). Positions are the Food
 * Standards Agency's or the source page's, except the first three, which are OpenStreetMap's.
 */
const venues: Venue[] = [
  {
    source_ref: "holyhead-leisure-centre", type: "leisure_centre", name: "Holyhead Leisure Centre", name_cy: "Canolfan Hamdden Caergybi",
    address: "Kingsland Road, Holyhead", postcode: "LL65 2YE", telephone: "01407 764111", lat: 53.29553, lon: -4.62927,
    facilities: { swimming_pool: true, gym: true, sports_hall: true },
    website: `${council}/Holyhead-Leisure-Centre/Holyhead-Leisure-Centre.aspx`, source_url: `${council}/Holyhead-Leisure-Centre/Holyhead-Leisure-Centre.aspx`,
  },
  {
    source_ref: "plas-arthur-leisure-centre", type: "leisure_centre", name: "Plas Arthur Leisure Centre", name_cy: "Canolfan Hamdden Plas Arthur",
    address: "Glanhwfa Road, Llangefni", postcode: "LL77 7QX", telephone: "01248 722966", lat: 53.25606, lon: -4.31803,
    facilities: { swimming_pool: true, gym: true, sports_hall: true, all_weather_pitch: true },
    website: `${council}/Plas-Arthur-Leisure-Centre/Plas-Arthur-Leisure-Centre.aspx`, source_url: `${council}/Plas-Arthur-Leisure-Centre/Plas-Arthur-Leisure-Centre.aspx`,
  },
  {
    source_ref: "amlwch-leisure-centre", type: "leisure_centre", name: "Amlwch Leisure Centre", name_cy: "Canolfan Hamdden Amlwch",
    address: "Pentrefelin, Amlwch", postcode: "LL68 9TH", telephone: "01407 830060", lat: 53.40319, lon: -4.34927,
    facilities: { swimming_pool: true, gym: true, sports_hall: true },
    website: `${council}/Amlwch-Leisure-Centre/Amlwch-Leisure-Centre.aspx`, source_url: `${council}/Amlwch-Leisure-Centre/Amlwch-Leisure-Centre.aspx`,
  },
  {
    source_ref: "david-hughes-leisure-centre", type: "leisure_centre", name: "David Hughes Leisure Centre", name_cy: "Canolfan Hamdden David Hughes",
    address: "Pentraeth Road, Menai Bridge", postcode: "LL59 5SS", telephone: "01248 715653", lat: 53.228204, lon: -4.177137,
    facilities: { gym: true, sports_hall: true, dance_studio: true, all_weather_pitch: true, wheelchair: true },
    website: `${council}/David-Hughes-Leisure-Centre/David-Hughes-Leisure-Centre.aspx`, source_url: `${council}/David-Hughes-Leisure-Centre/David-Hughes-Leisure-Centre.aspx`,
  },
  {
    source_ref: "llangefni-rugby-club", type: "rugby", name: "Llangefni Rugby Club", name_cy: "Clwb Rygbi Llangefni",
    address: "Cae Smyrna, Glanhwfa Road, Llangefni", postcode: "LL77 7EU", lat: 53.254997, lon: -4.311673,
    website: "https://www.clwbrygbillangefni.co.uk/", source_url: "https://www.clwbrygbillangefni.co.uk/contact-us",
  },
  {
    source_ref: "menai-bridge-rugby-club", type: "rugby", name: "Menai Bridge Rugby Club", name_cy: "Clwb Rygbi Porthaethwy",
    address: "Mona Road, Menai Bridge", postcode: "LL59 5EB", lat: 53.225737, lon: -4.166959, source_url: "https://ratings.food.gov.uk/business/118682",
  },
  {
    source_ref: "holyhead-sailing-club", type: "watersports", name: "Holyhead Sailing Club", name_cy: "Clwb Hwylio Caergybi",
    address: "Beach Road, Porthyfelin, Holyhead", postcode: "LL65 1YD", lat: 53.3178576, lon: -4.6412728, source_url: "https://ratings.food.gov.uk/business/430444",
  },
  {
    source_ref: "red-wharf-bay-sailing-club", type: "watersports", name: "Red Wharf Bay Sailing and Watersports Club", name_cy: "Clwb Hwylio a Chwaraeon Dŵr Traeth Coch",
    address: "Traeth Bychan", lat: 53.3386, lon: -4.230246, website: "https://www.redwharfbaysc.co.uk/", source_url: "https://www.redwharfbaysc.co.uk/",
  },
  {
    source_ref: "trearddur-bay-football-club", type: "football", name: "Trearddur Bay Football Club", name_cy: "Clwb Pêl-droed Bae Trearddur",
    address: "Lôn Isallt, Trearddur Bay", postcode: "LL65 2UN", lat: 53.280213, lon: -4.623223, source_url: "https://ratings.food.gov.uk/business/133231",
  },
  {
    source_ref: "anglesey-riding-centre", type: "riding", name: "Anglesey Riding Centre", name_cy: "Canolfan Farchogaeth Ynys Môn",
    address: "Tal-y-Foel, Dwyran", postcode: "LL61 6LQ", telephone: "01248 430377", lat: 53.1495, lon: -4.29973,
    source_url: "https://www.visitwales.com/activity/activity/anglesey-riding-centre-527321",
  },
];

export const listedRows = (): PlaceRow[] => venues.map((v) => ({ ...v, kind: "sport" }));
