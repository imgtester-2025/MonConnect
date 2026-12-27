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

export const storyEras = ["ancient", "princes", "crown", "industry", "modern"] as const;

/** Each entry's page was checked on this date. `year` only sets the order: the date shown is in the dictionaries, as is the wording. */
export const storyChecked = "2026-12-27";
export const languageStory = [
  { key: "brittonic", year: -500, era: "ancient", source: wiki("Common_Brittonic") },
  { key: "split", year: 550, era: "princes", source: wiki("Common_Brittonic") },
  { key: "stone", year: 800, era: "princes", source: wiki("Cadfan_Stone") },
  { key: "bible", year: 1567, era: "crown", source: wiki("Welsh_language") },
  { key: "welshNot", year: 1850, era: "industry", source: wiki("Welsh_Not") },
  { key: "patagonia", year: 1865, era: "industry", source: wiki("Welsh_settlement_in_Argentina") },
  { key: "lecture", year: 1962, era: "modern", source: wiki("Tynged_yr_Iaith") },
  { key: "s4c", year: 1982, era: "modern", source: wiki("S4C") },
  { key: "official", year: 1993, era: "modern", source: wiki("Welsh_language") },
  { key: "today", year: 2021, era: "modern", source: { name: "Welsh Government", url: "https://www.gov.wales/welsh-language-wales-census-2021-html" } },
] as const;
export const walesStory = [
  { key: "firstPeople", year: -228000, era: "ancient", source: wiki("History_of_Wales") },
  { key: "farmers", year: -4000, era: "ancient", source: wiki("History_of_Wales") },
  { key: "druids", year: 60, era: "ancient", source: wiki("Anglesey") },
  { key: "kingdoms", year: 450, era: "princes", source: wiki("Anglesey") },
  { key: "hywel", year: 942, era: "princes", source: wiki("Hywel_Dda") },
  { key: "llywelyn", year: 1282, era: "princes", source: wiki("History_of_Wales") },
  { key: "glyndwr", year: 1400, era: "crown", source: wiki("History_of_Wales") },
  { key: "tudors", year: 1485, era: "crown", source: wiki("Tudors_of_Penmynydd") },
  { key: "union", year: 1535, era: "crown", source: wiki("Laws_in_Wales_Acts_1535_and_1542") },
  { key: "copper", year: 1768, era: "industry", source: wiki("Parys_Mountain") },
  { key: "tryweryn", year: 1965, era: "modern", source: wiki("Capel_Celyn") },
  { key: "senedd", year: 1999, era: "modern", source: wiki("History_of_Wales") },
] as const;

export type StoryThread = "language" | "wales";
/** Both stories in one line, oldest first. */
export const storyMoments = [
  ...languageStory.map((e) => ({ ...e, thread: "language" as const })),
  ...walesStory.map((e) => ({ ...e, thread: "wales" as const })),
].sort((a, b) => a.year - b.year);

/** The moment at the other end of a step, stopping at the first and last. */
export function stepFrom(keys: readonly string[], current: string, by: number): string {
  const i = keys.indexOf(current);
  return keys[Math.min(Math.max(i + by, 0), keys.length - 1)];
}
