import { describe, expect, it } from "vitest";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";
import { menuIcons } from "@/lib/menu-icons";
import { changed, entryId, entryName, groupPhoto, inOrder, isGroup, movedTo, originalMenu, readMenu, saveMenu, swapped, usualName, type Menu, type MenuGroup } from "@/lib/menu";

const group = (menu: Menu, id: string) => menu.find((e): e is MenuGroup => isGroup(e) && e.group === id)!;
const pages = (menu: Menu) => menu.flatMap((e) => (isGroup(e) ? e.items : [e])).map((l) => l.slug).sort();
const english = (nav: string) => usualName(en, nav);

describe("main menu editor", () => {
  it("names every link and group of the original menu in both languages", () => {
    for (const t of [en, cy]) for (const e of originalMenu()) for (const entry of isGroup(e) ? [e, ...e.items] : [e]) {
      expect(entryName(entry, "en", (nav) => usualName(t, nav)), entryId(entry)).not.toBe("");
    }
  });
  it("saves nothing for the original menu, and reads nothing or nonsense as the original", () => {
    expect(saveMenu(originalMenu())).toEqual({});
    for (const bad of [undefined, null, {}, "text", [], { entries: "x" }, { entries: [] }, { entries: [5] }]) expect(readMenu(bad)).toEqual(originalMenu());
  });
  it("keeps order, names, moves and hiding through a save", () => {
    let menu = swapped(originalMenu(), 1, -1);
    menu = movedTo(menu, "jobs", null);
    menu = movedTo(menu, "travel", "explore");
    menu = changed(menu, "places", { en: " Days out ", hidden: true });
    const back = readMenu(JSON.parse(JSON.stringify(saveMenu(menu))));
    expect(back.map(entryId)).toEqual(["whats-on", "group:explore", "group:buySell", "group:localInfo", "group:businesses", "the-islander", "jobs"]);
    expect(group(back, "explore").items.at(-1)?.slug).toBe("travel");
    expect(group(back, "explore").items.find((l) => l.slug === "places")).toMatchObject({ en: "Days out", hidden: true });
    expect(pages(back)).toEqual(pages(originalMenu()));
  });
  it("adds pages the site has gained and drops ones it has lost", () => {
    const back = readMenu({ entries: [{ page: "travel" }, { page: "gone" }, { group: "explore", items: [{ page: "travel" }, { page: "cameras" }] }] });
    expect(pages(back)).toEqual(pages(originalMenu()));
    expect(back.slice(0, 2).map(entryId)).toEqual(["travel", "group:explore"]);
    expect(group(back, "explore").items[0].slug).toBe("cameras");
    expect(back.map(entryId)).toContain("whats-on");
  });
  it("runs a group from A to Z in each language until it has its own order", () => {
    const explore = group(originalMenu(), "explore");
    const names = inOrder(explore, "en", english).map((l) => entryName(l, "en", english));
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(inOrder({ ...explore, own: true }, "en", english)).toEqual(explore.items);
  });
  it("tells the Businesses group from the Businesses page", () => {
    const menu = changed(originalMenu(), "businesses", { hidden: true });
    expect(group(menu, "businesses").hidden).toBeUndefined();
    expect(group(menu, "businesses").items.find((l) => l.slug === "businesses")?.hidden).toBe(true);
    expect(group(changed(originalMenu(), "group:businesses", { en: "Trade" }), "businesses")).toMatchObject({ en: "Trade" });
  });
  it("has an icon for every link", () => {
    // The Islander has its own little picture, in island-mark.tsx.
    for (const e of originalMenu()) for (const l of isGroup(e) ? e.items : [e]) if (l.nav !== "islander") expect(menuIcons[l.nav], l.nav).toBeTruthy();
  });
  it("keeps the photo chosen for a group, and ignores one the site doesn't have", () => {
    const back = readMenu(saveMenu(changed(changed(originalMenu(), "group:explore", { photo: "none" }), "group:buySell", { photo: "benllech" })));
    expect(["explore", "buySell", "localInfo"].map((g) => groupPhoto(group(back, g)))).toEqual(["none", "benllech", "menai-bridge"]);
    expect(groupPhoto(group(readMenu({ entries: [{ group: "explore", photo: "gone", items: [] }] }), "explore"))).toBe("beaumaris-castle");
  });
  it("keeps links without changes as they were at the ends of a list", () => {
    expect(swapped(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(swapped(["a", "b"], 1, 1)).toEqual(["a", "b"]);
    expect(swapped(["a", "b"], 1, -1)).toEqual(["b", "a"]);
  });
});
