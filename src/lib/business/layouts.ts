/**
 * Business page layouts by niche. The layout comes from the category (categories.page_layout),
 * so administrators change it in data, not code. Labels live in the i18n dictionaries.
 */
export const pageLayouts = ["general", "trades", "food", "accommodation", "retail", "wellbeing", "attraction", "services"] as const;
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
};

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
}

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
