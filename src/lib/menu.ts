import type { Dictionary, Locale } from "@/lib/i18n";
import { mainNav, type NavItem } from "@/lib/routes";
import { photos, type PhotoKey } from "@/lib/photos";
import { byLabel } from "@/lib/sort";

/** What an administrator has changed about a link or a group. No name means its usual one. */
interface Changes { en?: string; cy?: string; hidden?: boolean }
export type MenuLink = NavItem & Changes;
/** `own`: the links keep the order they are in. Otherwise they run from A to Z in each language. `photo`: chosen in place of the usual one. */
export type MenuGroup = Changes & { group: string; own?: boolean; photo?: MenuPhoto; items: MenuLink[] };
export type MenuPhoto = PhotoKey | "none";
export type MenuEntry = MenuLink | MenuGroup;
export type Menu = MenuEntry[];

export const menuSetting = "menu.main";
/** Remembers the menu on this device, so the next page opens with it. */
export const menuStorageKey = "mc-menu";
export const longestName = 40;
export const mostEntries = 20;
/** More than this along the top can need a second row on a small computer. */
export const comfortableTop = 7;

const usualPhotos: Record<string, PhotoKey> = { explore: "beaumaris-castle", buySell: "beaumaris-moorings", localInfo: "menai-bridge", businesses: "beaumaris-seafront" };
/** The photo beside a group's links on a computer, unless another or none was chosen. */
export const groupPhoto = (group: MenuGroup): MenuPhoto => group.photo ?? usualPhotos[group.group] ?? "south-stack";
/** Photos to choose from; the second one of South Stack has the same name as the first. */
export const menuPhotos = (Object.keys(photos) as PhotoKey[]).filter((key) => key !== "south-stack-thrift");

export const isGroup = (entry: MenuEntry): entry is MenuGroup => "group" in entry;
export const groupId = (group: string) => `group:${group}`;
/** Groups are marked, because a page can have the same name: Businesses is both. */
export const entryId = (entry: MenuEntry) => (isGroup(entry) ? groupId(entry.group) : entry.slug);

/** The menu as the site comes: the one in routes.ts. */
export function originalMenu(): Menu {
  return mainNav.map((e) => ("group" in e ? { group: e.group, items: e.items.map((i) => ({ ...i })) } : { ...e }));
}

/** The usual name of a page or group; empty for a group an administrator added. */
export function usualName(t: Dictionary, nav: string): string {
  if (nav === "myGuide") return t.explore.guide.nav;
  if (nav === "localHelp") return t.helpNear.title;
  if (nav === "radio") return t.radio.title;
  if (nav === "donate") return t.donations.nav;
  if (nav === "islander") return t.magazine.title;
  return Object.hasOwn(t.nav, nav) ? t.nav[nav as keyof Dictionary["nav"]] : "";
}

/** Every usual name by its key, for showing both languages side by side. */
export function usualNames(t: Dictionary): Record<string, string> {
  return Object.fromEntries(mainNav.flatMap((e) => ("group" in e ? [e.group, ...e.items.map((i) => i.nav)] : [e.nav])).map((nav) => [nav, usualName(t, nav)]));
}

export function entryName(entry: MenuEntry, locale: Locale, usual: (nav: string) => string): string {
  return entry[locale] || usual(isGroup(entry) ? entry.group : entry.nav) || entry.en || entry.cy || "";
}

/** A group's links in the order they are shown. */
export function inOrder(group: MenuGroup, locale: Locale, usual: (nav: string) => string): MenuLink[] {
  return group.own ? group.items : byLabel(group.items, (i) => entryName(i, locale, usual), locale);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function changes(raw: Record<string, unknown>): Changes {
  const name = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, longestName) : "");
  const [en, cy] = [name(raw.en), name(raw.cy)];
  return { ...(en && { en }), ...(cy && { cy }), ...(raw.hidden === true && { hidden: true }) };
}

const photo = (v: unknown) => (v === "none" || (typeof v === "string" && Object.hasOwn(photos, v)) ? { photo: v as MenuPhoto } : {});

/**
 * The menu from the saved setting. Pages the site no longer has are dropped, and pages added to the
 * site since it was saved join their usual group, so a saved menu never hides a new section.
 */
export function readMenu(value: unknown): Menu {
  const original = originalMenu();
  const entries = isObject(value) && Array.isArray(value.entries) ? value.entries.filter(isObject) : [];
  if (!entries.length) return original;

  const unplaced = new Map(original.flatMap((e) => (isGroup(e) ? e.items : [e])).map((link) => [link.slug, link]));
  const link = (raw: Record<string, unknown>): MenuLink[] => {
    const known = unplaced.get(String(raw.page));
    if (!known) return [];
    unplaced.delete(known.slug);
    return [{ ...known, ...changes(raw) }];
  };
  const groups = new Set<string>();
  const menu = entries.flatMap((raw): Menu => {
    if (typeof raw.group !== "string") return link(raw);
    if (groups.has(raw.group)) return [];
    groups.add(raw.group);
    return [{ group: raw.group, ...changes(raw), ...(raw.own === true && { own: true }), ...photo(raw.photo), items: Array.isArray(raw.items) ? raw.items.filter(isObject).flatMap(link) : [] }];
  });

  for (const e of original) {
    const missing = (isGroup(e) ? e.items : [e]).filter((l) => unplaced.has(l.slug));
    if (!missing.length) continue;
    const home = isGroup(e) && menu.find((m): m is MenuGroup => isGroup(m) && m.group === e.group);
    if (home) home.items.push(...missing);
    else if (isGroup(e)) menu.push({ ...e, items: missing });
    else menu.push(e);
  }
  return menu;
}

/** What is saved: only the order and what was changed. Empty for the original menu. */
export function saveMenu(menu: Menu): Record<string, unknown> {
  const link = (l: MenuLink) => ({ page: l.slug, ...changes({ ...l }) });
  const write = (m: Menu) => m.map((e) => (isGroup(e) ? { group: e.group, ...changes({ ...e }), ...(e.own && { own: true }), ...photo(e.photo), items: e.items.map(link) } : link(e)));
  const entries = write(menu);
  return JSON.stringify(entries) === JSON.stringify(write(originalMenu())) ? {} : { entries };
}

/** Takes one place up or down; the ends stay put. */
export function swapped<T>(list: readonly T[], from: number, by: -1 | 1): T[] {
  const next = [...list];
  const to = from + by;
  if (from < 0 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Puts a link at the end of a group, or at the end of the top row when `group` is null. */
export function movedTo(menu: Menu, slug: string, group: string | null): Menu {
  const found = menu.flatMap((e) => (isGroup(e) ? e.items : [e])).find((l) => l.slug === slug);
  if (!found) return menu;
  const rest = menu.filter((e) => isGroup(e) || e.slug !== slug).map((e) => (isGroup(e) ? { ...e, items: e.items.filter((l) => l.slug !== slug) } : e));
  return group === null ? [...rest, found] : rest.map((e) => (isGroup(e) && e.group === group ? { ...e, items: [...e.items, found] } : e));
}

export function changed(menu: Menu, id: string, by: Partial<MenuGroup>): Menu {
  return menu.map((e) => {
    if (entryId(e) === id) return { ...e, ...by } as MenuEntry;
    return isGroup(e) ? { ...e, items: e.items.map((l) => (l.slug === id ? { ...l, ...by } as MenuLink : l)) } : e;
  });
}
