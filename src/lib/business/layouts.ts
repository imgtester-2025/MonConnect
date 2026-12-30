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

const factsByLayout = {
  general: ["free_quotes", "home_visits", "evenings_weekends", "card_payments", "parking", "step_free"],
  trades: ["free_quotes", "emergency", "evenings_weekends", "card_payments"],
  food: ["takeaway", "local_delivery", "dogs_welcome", "family_friendly", "parking", "step_free", "wifi", "card_payments"],
  accommodation: ["parking", "wifi", "dogs_welcome", "family_friendly", "step_free"],
  retail: ["click_collect", "local_delivery", "gift_vouchers", "card_payments", "parking", "step_free"],
  wellbeing: ["walk_ins", "home_visits", "evenings_weekends", "gift_vouchers", "card_payments", "parking", "step_free"],
  attraction: ["family_friendly", "dogs_welcome", "gift_vouchers", "card_payments", "parking", "step_free"],
  services: ["free_consultation", "home_visits", "remote_help", "evenings_weekends", "card_payments"],
  packages: ["free_consultation", "remote_help", "monthly_payments", "evenings_weekends"],
} as const satisfies Record<PageLayout, readonly string[]>;
export type PageFact = (typeof factsByLayout)[PageLayout][number];

/** The "Good to know" facts a layout offers. */
export const factsFor = (layout: PageLayout): readonly PageFact[] => factsByLayout[layout];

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
