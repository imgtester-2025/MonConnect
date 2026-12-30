/**
 * Business page layouts by niche. The layout comes from the category (categories.page_layout),
 * so administrators change it in data, not code. Labels live in the i18n dictionaries.
 */
export const pageLayouts = ["general", "trades", "food", "accommodation", "retail", "wellbeing", "attraction", "services", "packages"] as const;
export type PageLayout = (typeof pageLayouts)[number];

export interface LayoutConfig {
  /** Items grouped under section headings (menus). */
  grouped: boolean;
  /** Items shown as cards with photos (products, rooms). */
  cards: boolean;
  /** The main call to action: phone first (orders) or the enquiry form first (quotes, bookings). */
  cta: "call" | "enquire";
  /** Items come before the description (people visit a take-away page for the menu). */
  itemsFirst: boolean;
}

const configs: Record<PageLayout, LayoutConfig> = {
  general: { grouped: false, cards: false, cta: "enquire", itemsFirst: false },
  trades: { grouped: false, cards: false, cta: "enquire", itemsFirst: false },
  food: { grouped: true, cards: false, cta: "call", itemsFirst: true },
  accommodation: { grouped: false, cards: true, cta: "enquire", itemsFirst: false },
  retail: { grouped: false, cards: true, cta: "enquire", itemsFirst: true },
  wellbeing: { grouped: true, cards: false, cta: "enquire", itemsFirst: false },
  attraction: { grouped: false, cards: true, cta: "enquire", itemsFirst: false },
  services: { grouped: false, cards: false, cta: "enquire", itemsFirst: false },
  packages: { grouped: false, cards: false, cta: "enquire", itemsFirst: false },
};

/**
 * Tailored pages (the `tailored_page` plan feature): a page can hold several lists, each with the
 * details that suit it. Other plans have one list, shown as the layout's own.
 */
export const itemLists = ["products", "services", "packages", "menu", "rooms", "treatments", "activities"] as const;
export type ItemList = (typeof itemLists)[number];

export const availabilities = ["in_stock", "made_to_order", "out_of_stock"] as const;
export type Availability = (typeof availabilities)[number];
export const dietaryTags = ["vegetarian", "vegan", "gluten_free"] as const;
export type DietaryTag = (typeof dietaryTags)[number];

export type ItemField = "section" | "photo" | "features" | "availability" | "duration" | "sleeps" | "dietary" | "featured";

export interface ListConfig {
  /** Photo cards, plain rows, or packages side by side. */
  view: "cards" | "rows" | "packages";
  /** What an item can carry besides its name, description and price. */
  fields: ItemField[];
}

export const listConfigs: Record<ItemList, ListConfig> = {
  products: { view: "cards", fields: ["section", "photo", "availability"] },
  services: { view: "rows", fields: ["section", "features"] },
  packages: { view: "packages", fields: ["features", "featured"] },
  menu: { view: "rows", fields: ["section", "photo", "dietary"] },
  rooms: { view: "cards", fields: ["photo", "sleeps", "features"] },
  treatments: { view: "rows", fields: ["section", "duration"] },
  activities: { view: "cards", fields: ["section", "photo", "duration"] },
};

/** The lists each layout offers. The first is the main one, and matches app.main_list in the database. */
const layoutLists: Record<PageLayout, [ItemList, ...ItemList[]]> = {
  general: ["services", "products", "packages"],
  trades: ["services", "packages", "products"],
  food: ["menu", "products"],
  accommodation: ["rooms", "packages"],
  retail: ["products", "services"],
  wellbeing: ["treatments", "packages", "products"],
  attraction: ["activities", "products"],
  services: ["services", "packages", "products"],
  packages: ["packages", "services", "products"],
};

/** The layout's lists in order, then any others that still hold items (after a change of page type). */
export function listsFor(layout: PageLayout, items: { list: ItemList }[] = []): ItemList[] {
  const offered = layoutLists[layout];
  return [...offered, ...itemLists.filter((l) => !offered.includes(l) && items.some((i) => i.list === l))];
}

/** Every fact a page can hold. The database accepts the same list (organisations_page_facts_check). */
export const pageFacts = [
  "free_quotes", "free_consultation", "emergency", "evenings_weekends", "home_visits", "remote_help",
  "walk_ins", "card_payments", "monthly_payments", "click_collect", "local_delivery", "gift_vouchers",
  "takeaway", "dogs_welcome", "family_friendly", "parking", "step_free", "wifi",
  "insured", "planning_help", "references", "landlord_certificates", "ev_chargers", "drop_off",
  "no_fix_no_fee", "bilingual_websites", "aftercare", "mot", "courtesy_car", "car_collection",
  "breakdown", "dbs_checked", "own_supplies", "holiday_lets", "waste_removed", "regular_visits",
  "tree_work", "breakfast", "ev_charging", "book_ahead", "airport_ferry", "wheelchair_vehicle",
  "large_groups", "takes_bookings", "phone_orders", "outdoor_seating", "indoor_seating", "live_music",
  "shows_sport", "cakes_to_order", "dairy_free", "online_sessions", "weddings", "farm_gate",
  "trade_orders", "posts_orders", "visitors_welcome", "pet_collection", "overnight_stays",
  "commissions", "by_appointment",
] as const;
export type PageFact = (typeof pageFacts)[number];

/** For categories without options of their own, and for a page type the owner chose instead. */
const factsByLayout: Record<PageLayout, readonly PageFact[]> = {
  general: ["free_quotes", "home_visits", "evenings_weekends", "card_payments", "parking", "step_free"],
  trades: ["free_quotes", "emergency", "evenings_weekends", "insured", "card_payments"],
  food: ["takeaway", "local_delivery", "dogs_welcome", "family_friendly", "parking", "step_free", "wifi", "card_payments"],
  accommodation: ["breakfast", "parking", "wifi", "dogs_welcome", "family_friendly", "step_free", "ev_charging"],
  retail: ["click_collect", "local_delivery", "posts_orders", "commissions", "by_appointment", "gift_vouchers", "card_payments", "parking", "step_free"],
  wellbeing: ["walk_ins", "home_visits", "evenings_weekends", "gift_vouchers", "card_payments", "parking", "step_free"],
  attraction: ["family_friendly", "dogs_welcome", "gift_vouchers", "card_payments", "parking", "step_free"],
  services: ["free_consultation", "home_visits", "remote_help", "evenings_weekends", "card_payments"],
  packages: ["free_consultation", "remote_help", "monthly_payments", "evenings_weekends"],
};

/** Which registrations wording suits a business. Null hides the box: most shops and kitchens have none to give. */
export type RegistrationHint = "general" | "builders" | "plumbers" | "electricians" | "garages" | "taxis" | "professional" | "pets" | "producers" | "visitors";
const registrationsByLayout: Record<PageLayout, RegistrationHint | null> = {
  general: "general", trades: "general", food: null, accommodation: "visitors", retail: null, wellbeing: "professional",
  attraction: "visitors", services: "general", packages: null,
};

interface CategoryOptions {
  /** The layout these belong to. They're set aside when the page uses another. */
  layout: PageLayout;
  facts: readonly PageFact[];
  registrations: RegistrationHint | null;
}

const eatIn: CategoryOptions = { layout: "food", facts: ["takes_bookings", "takeaway", "outdoor_seating", "dogs_welcome", "family_friendly", "parking", "step_free", "wifi"], registrations: null };
const pub: CategoryOptions = { layout: "food", facts: ["takes_bookings", "outdoor_seating", "dogs_welcome", "family_friendly", "live_music", "shows_sport", "parking", "step_free"], registrations: null };
const takeaway: CategoryOptions = { layout: "food", facts: ["phone_orders", "local_delivery", "indoor_seating", "card_payments", "parking", "step_free"], registrations: null };

/** By category slug. A category an administrator adds later gets its layout's options. */
export const categoryOptions: Record<string, CategoryOptions> = {
  builders: { layout: "trades", facts: ["free_quotes", "insured", "references", "planning_help"], registrations: "builders" },
  plumbers: { layout: "trades", facts: ["free_quotes", "emergency", "evenings_weekends", "landlord_certificates", "insured", "card_payments"], registrations: "plumbers" },
  electricians: { layout: "trades", facts: ["free_quotes", "emergency", "evenings_weekends", "landlord_certificates", "ev_chargers", "insured"], registrations: "electricians" },
  garages: { layout: "trades", facts: ["mot", "courtesy_car", "car_collection", "breakdown", "card_payments"], registrations: "garages" },
  cleaning: { layout: "trades", facts: ["free_quotes", "regular_visits", "holiday_lets", "own_supplies", "dbs_checked", "insured"], registrations: "general" },
  gardening: { layout: "trades", facts: ["free_quotes", "regular_visits", "tree_work", "waste_removed", "insured"], registrations: "general" },
  "it-web": { layout: "services", facts: ["home_visits", "remote_help", "drop_off", "no_fix_no_fee", "evenings_weekends", "card_payments"], registrations: null },
  professional: { layout: "services", facts: ["free_consultation", "home_visits", "remote_help", "evenings_weekends", "step_free"], registrations: "professional" },
  taxis: { layout: "services", facts: ["book_ahead", "airport_ferry", "wheelchair_vehicle", "large_groups", "evenings_weekends", "card_payments"], registrations: "taxis" },
  pets: { layout: "services", facts: ["home_visits", "pet_collection", "overnight_stays", "evenings_weekends", "insured"], registrations: "pets" },
  "web-design": { layout: "packages", facts: ["free_consultation", "monthly_payments", "bilingual_websites", "aftercare", "remote_help"], registrations: null },
  agriculture: { layout: "retail", facts: ["farm_gate", "click_collect", "local_delivery", "trade_orders", "parking"], registrations: "producers" },
  "food-producers": { layout: "retail", facts: ["visitors_welcome", "click_collect", "local_delivery", "posts_orders", "trade_orders"], registrations: "producers" },
  "hair-beauty": { layout: "wellbeing", facts: ["walk_ins", "home_visits", "evenings_weekends", "weddings", "gift_vouchers", "step_free"], registrations: "professional" },
  wellbeing: { layout: "wellbeing", facts: ["home_visits", "online_sessions", "evenings_weekends", "gift_vouchers", "parking", "step_free"], registrations: "professional" },
  "cafes-restaurants": eatIn,
  restaurants: eatIn,
  cafes: eatIn,
  "fine-dining": eatIn,
  carveries: eatIn,
  "pubs-bars": pub,
  pubs: pub,
  bars: pub,
  takeaways: takeaway,
  "fish-and-chips": takeaway,
  bakeries: { layout: "food", facts: ["cakes_to_order", "click_collect", "takeaway", "indoor_seating", "card_payments", "step_free"], registrations: null },
  "ice-cream": { layout: "food", facts: ["takeaway", "outdoor_seating", "dairy_free", "dogs_welcome", "card_payments", "step_free"], registrations: null },
};

const optionsFor = (layout: PageLayout, category?: string | null) => {
  const own = category ? categoryOptions[category] : undefined;
  return own?.layout === layout ? own : undefined;
};

/** The "Good to know" facts offered for a business's category, or for its page type. */
export function factsFor(layout: PageLayout, category?: string | null): readonly PageFact[] {
  return optionsFor(layout, category)?.facts ?? factsByLayout[layout];
}

export function registrationHint(layout: PageLayout, category?: string | null): RegistrationHint | null {
  const own = optionsFor(layout, category);
  return own ? own.registrations : registrationsByLayout[layout];
}

/** One line each: trimmed, blanks dropped, within what the database accepts. */
export function featureLines(text: string): string[] {
  return text.split("\n").map((l) => l.trim().slice(0, 100)).filter(Boolean).slice(0, 12);
}

type Placed = { id: string; list: ItemList; section: string | null };

/** Every item id in page order: by list, then category, then the owner's order. */
export function pageOrder(items: Placed[], layout: PageLayout): string[] {
  return listsFor(layout, items).flatMap((l) => groupItems(items.filter((i) => i.list === l)).flatMap((g) => g.items.map((i) => i.id)));
}

/** The new page order after moving an item, or a whole category, one place. Null when it can't move. */
export function moveInOrder(items: Placed[], layout: PageLayout, move: { id: string } | { list: ItemList; section: string }, by: 1 | -1): string[] | null {
  const lists = listsFor(layout, items).map((l) => ({ list: l, groups: groupItems(items.filter((i) => i.list === l)) }));
  for (const { list, groups } of lists) {
    const row: unknown[] | undefined = "id" in move ? groups.find((g) => g.items.some((i) => i.id === move.id))?.items : list === move.list ? groups : undefined;
    if (!row) continue;
    const at = "id" in move ? row.findIndex((i) => (i as Placed).id === move.id) : groups.findIndex((g) => g.section === move.section);
    const to = at + by;
    // Items without a category always come first, so nothing moves above them.
    if (at < 0 || to < 0 || to >= row.length || (!("id" in move) && groups[to].section === null)) return null;
    [row[at], row[to]] = [row[to], row[at]];
    return lists.flatMap((l) => l.groups.flatMap((g) => g.items.map((i) => i.id)));
  }
  return null;
}

export function asLayout(value: string | null | undefined): PageLayout {
  return (pageLayouts as readonly string[]).includes(value ?? "") ? (value as PageLayout) : "general";
}

export function layoutConfig(layout: string | null | undefined): LayoutConfig {
  return configs[asLayout(layout)];
}

export interface PageItem {
  id: string;
  name: string;
  description: string | null;
  price_text: string | null;
  section: string | null;
  image_path: string | null;
  list: ItemList;
  features: string[];
  availability: Availability | null;
  duration_text: string | null;
  sleeps: number | null;
  dietary: DietaryTag[];
  featured: boolean;
  position: number;
}

export const itemColumns =
  "id, name, description, price_text, section, image_path, list, features, availability, duration_text, sleeps, dietary, featured, position";

/** Groups items under their section headings, keeping the owner's order. Unsectioned items come first. */
export function groupItems<T extends { section: string | null }>(items: T[]): { section: string | null; items: T[] }[] {
  const groups: { section: string | null; items: T[] }[] = [];
  for (const item of items) {
    const key = item.section?.trim() || null;
    let group = groups.find((g) => g.section === key);
    if (!group) {
      group = { section: key, items: [] };
      if (key === null) groups.unshift(group);
      else groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** Link for a sample page preview, shared with the business by an administrator. */
export function previewLink(origin: string, locale: string, slug: string, token: string): string {
  const params = new URLSearchParams({ slug, preview: token });
  return `${origin.replace(/\/$/, "")}/${locale}/business/?${params.toString()}`;
}
