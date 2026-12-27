/** What each group of resources is for, in the order the Learn Welsh page shows them. */
export const learnKinds = ["class", "online", "video", "listen", "tool", "family"] as const;
/** "history" links show on the story page instead. */
export const resourceKinds = [...learnKinds, "history"] as const;
export type ResourceKind = (typeof resourceKinds)[number];

export const resourceCosts = ["free", "part", "paid"] as const;
export type ResourceCost = (typeof resourceCosts)[number];

export interface WelshResource {
  id: string;
  kind: ResourceKind;
  cost: ResourceCost;
  name_en: string;
  name_cy: string;
  about_en: string;
  about_cy: string;
  url: string;
  url_cy: string | null;
}

export const resourceColumns = "id, kind, cost, name_en, name_cy, about_en, about_cy, url, url_cy";

/** The groups that have something in them, in page order. */
export function groupResources(rows: readonly WelshResource[], kinds: readonly ResourceKind[]): { kind: ResourceKind; rows: WelshResource[] }[] {
  return kinds.map((kind) => ({ kind, rows: rows.filter((r) => r.kind === kind) })).filter((g) => g.rows.length > 0);
}

/** First phrases. The spellings of the sounds follow north Wales speech. */
export const phrases = [
  { key: "hello", welsh: "S'mae?" },
  { key: "morning", welsh: "Bore da" },
  { key: "howAreYou", welsh: "Sut dach chi?" },
  { key: "veryWell", welsh: "Da iawn, diolch" },
  { key: "please", welsh: "Os gwelwch yn dda" },
  { key: "thanks", welsh: "Diolch" },
  { key: "learning", welsh: "Dw i'n dysgu Cymraeg" },
  { key: "coffee", welsh: "Ga i goffi, plîs?" },
  { key: "cheers", welsh: "Iechyd da!" },
  { key: "bye", welsh: "Hwyl!" },
] as const;

/** Words found in Anglesey place names, each with a name that uses it. */
export const nameWords = [
  { key: "llan", word: "Llan", place: "Llangefni" },
  { key: "aber", word: "Aber", place: "Aberffraw" },
  { key: "caer", word: "Caer", place: "Caergybi" },
  { key: "porth", word: "Porth", place: "Porth Dafarch" },
  { key: "traeth", word: "Traeth", place: "Traeth Lligwy" },
  { key: "ynys", word: "Ynys", place: "Ynys Môn" },
  { key: "pen", word: "Pen", place: "Penmon" },
  { key: "moel", word: "Moel", place: "Moelfre" },
] as const;

const wiki = (page: string) => ({ name: "Wikipedia", url: `https://en.wikipedia.org/wiki/${page}` });

/** The page each entry was checked against. The wording is in the dictionaries. */
export const storyChecked = "2026-12-27";
export const languageStory = [
  { key: "brittonic", source: wiki("Common_Brittonic") },
  { key: "split", source: wiki("Common_Brittonic") },
  { key: "stone", source: wiki("Cadfan_Stone") },
  { key: "bible", source: wiki("Welsh_language") },
  { key: "welshNot", source: wiki("Welsh_Not") },
  { key: "patagonia", source: wiki("Welsh_settlement_in_Argentina") },
  { key: "lecture", source: wiki("Tynged_yr_Iaith") },
  { key: "s4c", source: wiki("S4C") },
  { key: "official", source: wiki("Welsh_language") },
  { key: "today", source: { name: "Welsh Government", url: "https://www.gov.wales/welsh-language-wales-census-2021-html" } },
] as const;
export const walesStory = [
  { key: "firstPeople", source: wiki("History_of_Wales") },
  { key: "farmers", source: wiki("History_of_Wales") },
  { key: "druids", source: wiki("Anglesey") },
  { key: "kingdoms", source: wiki("Anglesey") },
  { key: "hywel", source: wiki("Hywel_Dda") },
  { key: "llywelyn", source: wiki("History_of_Wales") },
  { key: "glyndwr", source: wiki("History_of_Wales") },
  { key: "tudors", source: wiki("Tudors_of_Penmynydd") },
  { key: "union", source: wiki("Laws_in_Wales_Acts_1535_and_1542") },
  { key: "copper", source: wiki("Parys_Mountain") },
  { key: "tryweryn", source: wiki("Capel_Celyn") },
  { key: "senedd", source: wiki("History_of_Wales") },
] as const;
