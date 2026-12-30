import data from "./content-photos.json";
import { contentPhoto, type ContentPhoto } from "@/lib/content-photos";
import { asLayout, type PageLayout } from "@/lib/business/layouts";
import type { PlaceCard } from "@/lib/places";

/**
 * Stand-in photos for things nobody has photographed yet: a plate of fish and chips for a
 * chip shop, a bookshelf for a book someone is giving away. They're never of the actual place,
 * item or business, so they must always be shown with the "Illustrative photo" label
 * (see IllustrativePhoto) as well as their credit.
 */
const themes = data.illustrations;
export type Theme = keyof typeof themes;

/** The same thing always gets the same photo, while its neighbours in a list get different ones. */
export function illustration(theme: Theme, seed: string): ContentPhoto {
  const keys = themes[theme];
  let hash = 0;
  for (const c of seed) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return contentPhoto(keys[hash % keys.length]).photo;
}

export const illustrations = (theme: Theme): ContentPhoto[] => themes[theme].map((k) => contentPhoto(k).photo);

/** What a food place serves, from its listed cuisine or its own name. The first match wins. */
const foodThemes: [RegExp, Theme][] = [
  [/kebab|turkish/, "kebab"],
  [/\bchip|chippy|fish.(and|&).chips|fryer|fish bar/, "fish_chips"],
  [/chinese|cantonese|mandarin|lotus|\bjade\b/, "chinese"],
  [/indian|tandoori|curry|bengal|spice|\bagra\b/, "indian"],
  [/\bthai\b/, "thai"],
  [/pizz/, "pizza"],
  [/burger|mcdonald/, "burger"],
  [/crep|pancake/, "crepe"],
  [/fried chicken/, "chicken"],
  [/dessert|waffle/, "dessert"],
  [/ice.?cream|hufen|\bice$/, "ice_cream"],
  [/tapas/, "tapas"],
  [/seafood|oyster/, "seafood"],
  [/sandwich|deli\b/, "sandwich"],
  [/tea.?room|scone|\bcakes?\b/, "tea"],
  [/golf/, "golf"],
  [/rugby|rygbi/, "rugby"],
  [/football/, "football"],
  [/cricket|criced/, "cricket"],
  [/sailing|yacht/, "sailing"],
  [/caravan|holiday (home )?park/, "caravan"],
];

const foodTypes: Partial<Record<PlaceCard["type"], Theme>> = {
  pub: "pub", bar: "pub", cafe: "cafe", restaurant: "restaurant", takeaway: "takeaway", ice_cream: "ice_cream",
};

/** What a sports venue is for. Types left out (halls, riding, skate parks) show their community instead. */
const sportThemes: Partial<Record<PlaceCard["type"], Theme>> = {
  leisure_centre: "swimming", fitness: "gym", golf: "golf", bowls: "bowls", football: "football", rugby: "rugby", cricket: "cricket",
  watersports: "sailing", climbing: "climbing", motorsport: "motorsport", cinema_arts: "cinema",
};

/** Null for places to visit, where a photo of somewhere else would mislead: show the community instead. */
export function placeTheme(p: Pick<PlaceCard, "kind" | "type" | "name" | "cuisine">): Theme | null {
  if (p.kind === "sport") return sportThemes[p.type] ?? null;
  if (p.kind !== "eat_drink") return null;
  const text = [...p.cuisine, p.name].join(" ").toLowerCase().replace(/_/g, " ");
  return foodThemes.find(([re]) => re.test(text))?.[1] ?? foodTypes[p.type] ?? "restaurant";
}

/** Marketplace categories, by slug. One an administrator adds later gets the general photo. */
export function listingTheme(slug: string | undefined): Theme {
  const theme = `item_${slug}`;
  return theme in themes ? (theme as Theme) : "general";
}

const layoutThemes: Record<PageLayout, Theme> = {
  general: "general", trades: "business_trades", food: "restaurant", accommodation: "business_accommodation", retail: "business_retail",
  wellbeing: "business_wellbeing", attraction: "business_attractions", services: "business_professional", packages: "business_it_web",
};

/** Business categories, by slug, then by the page layout the category uses. */
export function businessTheme(category: { slug: string; layout?: string } | null): Theme {
  const theme = `business_${category?.slug.replace(/-/g, "_")}`;
  return theme in themes ? (theme as Theme) : layoutThemes[asLayout(category?.layout)];
}
