"use client";

import { useEffect, useRef, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { refreshSiteState, useSiteState } from "@/components/site-state";
import { MenuIcon } from "@/components/menu-icon";
import { format, type Locale } from "@/lib/i18n";
import { photos, photoSrc } from "@/lib/photos";
import { byLabel } from "@/lib/sort";
import { pageOpen } from "@/lib/marketplace/open";
import {
  changed, comfortableTop, entryId, entryName, groupId, groupPhoto, inOrder, isGroup, longestName, menuPhotos, menuSetting, mostEntries, movedTo, originalMenu, readMenu, saveMenu, swapped,
  type Menu, type MenuEntry, type MenuGroup, type MenuLink, type MenuPhoto,
} from "@/lib/menu";

type Usual = Record<Locale, Record<string, string>>;

const Icon = ({ d, className = "h-5 w-5" }: { d: string; className?: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const up = "M12 19V5M6 11l6-6 6 6";
const down = "M12 5v14M6 13l6 6 6-6";
const pencil = "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3";
const chevron = "M6 9l6 6 6-6";

const iconButton = "flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-sea-900 hover:bg-sea-100 aria-disabled:cursor-default aria-disabled:text-slate-300 aria-disabled:hover:bg-transparent aria-expanded:bg-sea-100";

/** Puts the main menu's links in order, names them, groups them and hides them. Nothing changes on the site until it is saved. */
export function AdminMenuEditor({ usual }: { usual: Usual }) {
  const { supabase, t, locale } = useAdmin();
  const s = t.admin.menuEditor;
  const { radio, donations, markets, islander } = useSiteState();
  const [saved, setSaved] = useState<Menu | null>(null);
  const [menu, setMenu] = useState<Menu>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  // Moving a row can drop the keyboard's place, so it is put back once the row has moved.
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    void supabase.from("site_settings").select("value").eq("key", menuSetting).maybeSingle().then(({ data, error }) => {
      if (error) return feedback.fail(error);
      const now = readMenu(data?.value);
      setSaved(now);
      setMenu(now);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const unsaved = saved !== null && JSON.stringify(saveMenu(menu)) !== JSON.stringify(saveMenu(saved));
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [menu]);

  if (!saved) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const usualHere = (nav: string) => usual[locale][nav] ?? "";
  const name = (entry: MenuEntry) => entryName(entry, locale, usualHere) || s.newGroup;
  const sectionOff = (l: MenuLink) => (l.only === "radio" && !radio) || (l.only === "donate" && !donations?.charity) || (l.only === "islander" && !islander) || !pageOpen(l.slug, markets);
  const visible = (l: MenuLink) => !l.hidden && !sectionOff(l);
  const groups = menu.filter(isGroup);

  const update = (next: Menu) => {
    feedback.clear();
    setMenu(next);
  };
  const edit = (id: string, by: Partial<MenuGroup>) => update(changed(menu, id, by));

  /** Moves an entry of the top row, or a link within its group. */
  function move(entry: MenuEntry, by: -1 | 1, group?: MenuGroup) {
    const id = entryId(entry);
    const list: MenuEntry[] = group ? inOrder(group, locale, usualHere) : menu;
    const from = list.findIndex((e) => entryId(e) === id);
    if (from + by < 0 || from + by >= list.length) return;
    const next = swapped(list, from, by);
    focusNext.current = `${by < 0 ? "up" : "down"}-${id}`;
    setSaid(format(s.moved, { name: name(entry), place: from + by + 1, total: list.length }));
    if (group) edit(entryId(group), { items: next as MenuLink[], own: true });
    else update(next);
  }

  function place(link: MenuLink, group: string | null) {
    focusNext.current = `where-${link.slug}`;
    if (group) setOpen(groupId(group));
    update(movedTo(menu, link.slug, group));
  }

  function addGroup() {
    let n = 1;
    while (groups.some((g) => g.group === `group-${n}`)) n += 1;
    const group = `group-${n}`;
    const id = groupId(group);
    focusNext.current = `name-en-${id}`;
    setEditing(id);
    setOpen(id);
    update([...menu, { group, items: [] }]);
  }

  async function save() {
    const unnamed = groups.find((g) => !usual.en[g.group] && !(g.en?.trim() && g.cy?.trim()));
    if (unnamed) {
      setEditing(entryId(unnamed));
      return feedback.fail(s.needsName);
    }
    setBusy(true);
    const value = saveMenu(menu);
    const { data, error } = await supabase.from("site_settings").update({ value }).eq("key", menuSetting).select("key");
    setBusy(false);
    if (error || !data?.length) return feedback.fail(error ?? t.auth.genericError);
    const now = readMenu(value);
    setSaved(now);
    setMenu(now);
    feedback.ok(s.saved);
    void refreshSiteState();
  }

  const row = (entry: MenuEntry, place_: number, total: number, group?: MenuGroup) => {
    const id = entryId(entry);
    const label = name(entry);
    const isOpen = open === id;
    const link = isGroup(entry) ? null : entry;
    const count = isGroup(entry) ? entry.items.length : 0;
    const notes = [entry.hidden && s.hidden, link && sectionOff(link) && s.notShowing, link?.only === "phone" && s.phonesOnly].filter(Boolean);
    const text = (
      <span className="min-w-0 py-1.5">
        <span className={`block wrap-anywhere leading-tight ${group ? "font-medium" : "font-semibold"} ${entry.hidden ? "text-slate-500" : "text-sea-900"}`}>{label}</span>
        {(isGroup(entry) || notes.length > 0) && (
          <span className="block text-xs text-slate-600">
            {[isGroup(entry) && (count === 0 ? s.noLinks : count === 1 ? s.oneLink : format(s.links, { count })), ...notes].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
    );
    return (
      <div className="flex items-center">
        {isGroup(entry) ? (
          <button type="button" aria-expanded={isOpen} aria-controls={`links-${id}`} onClick={() => setOpen(isOpen ? null : id)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left">
            <Icon d={chevron} className={`h-4 w-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none ${isOpen ? "" : "-rotate-90"}`} />
            {text}
          </button>
        ) : <div className={`flex min-h-12 min-w-0 flex-1 items-center ${group ? "" : "pl-6"}`}>{text}</div>}
        <button type="button" className={iconButton} aria-expanded={editing === id} aria-label={format(s.edit, { name: label })} onClick={() => setEditing(editing === id ? null : id)} data-menu-edit={id}><Icon d={pencil} /></button>
        <button type="button" id={`up-${id}`} className={iconButton} aria-disabled={place_ === 0} aria-label={format(s.up, { name: label })} onClick={() => move(entry, -1, group)}><Icon d={up} /></button>
        <button type="button" id={`down-${id}`} className={iconButton} aria-disabled={place_ === total - 1} aria-label={format(s.down, { name: label })} onClick={() => move(entry, 1, group)}><Icon d={down} /></button>
      </div>
    );
  };

  const form = (entry: MenuEntry, group?: MenuGroup) => {
    const id = entryId(entry);
    if (editing !== id) return null;
    const key = isGroup(entry) ? entry.group : entry.nav;
    const added = isGroup(entry) && !usual.en[entry.group];
    return (
      <div className="mb-3 grid gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2" data-menu-form={id}>
        {(["en", "cy"] as const).map((l) => (
          <label key={l} className="block text-sm font-medium">
            {l === "en" ? s.nameEn : s.nameCy}
            <input id={`name-${l}-${id}`} lang={l} value={entry[l] ?? ""} placeholder={usual[l][key] ?? ""} maxLength={longestName} className={inputClass} onChange={(e) => edit(id, { [l]: e.target.value })} />
          </label>
        ))}
        {!added && <p className="text-xs text-slate-600 sm:col-span-2">{s.nameHint}</p>}
        {!isGroup(entry) && (
          <label className="block text-sm font-medium">
            {s.where}
            <select id={`where-${id}`} value={group?.group ?? ""} onChange={(e) => place(entry, e.target.value || null)} className={inputClass}>
              <option value="">{s.topRow}</option>
              {groups.map((g) => <option key={g.group} value={g.group}>{name(g)}</option>)}
            </select>
          </label>
        )}
        {isGroup(entry) && (
          <div>
            <label className="block text-sm font-medium">
              {s.photo}
              <select value={groupPhoto(entry)} onChange={(e) => edit(id, { photo: e.target.value as MenuPhoto })} className={inputClass} data-menu-photo-choice>
                <option value="none">{s.noPhoto}</option>
                {byLabel(menuPhotos, (p) => photos[p].place[locale], locale).map((p) => <option key={p} value={p}>{photos[p].place[locale]}</option>)}
              </select>
            </label>
            {/* eslint-disable-next-line @next/next/no-img-element -- static export: images are pre-sized files */}
            {groupPhoto(entry) !== "none" && <img src={photoSrc(groupPhoto(entry) as Exclude<MenuPhoto, "none">, 960)} alt="" className="mt-2 h-24 w-full max-w-60 rounded-md object-cover" />}
          </div>
        )}
        <label className="flex min-h-11 items-center gap-3 self-end text-sm font-medium">
          <input type="checkbox" role="switch" checked={!entry.hidden} onChange={() => edit(id, { hidden: !entry.hidden })}
            className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-slate-400 transition-colors before:absolute before:left-1 before:top-1 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:bg-teal-600 checked:before:translate-x-5" />
          {s.show}
        </label>
        {entry.hidden && !isGroup(entry) && <p className="text-xs text-slate-600 sm:col-span-2">{s.hiddenNote}</p>}
        {isGroup(entry) && (entry.items.length
          ? <p className="text-xs text-slate-600 sm:col-span-2">{s.removeHint}</p>
          : <p className="sm:col-span-2"><button type="button" className={buttonSecondary} onClick={() => update(menu.filter((e) => entryId(e) !== id))}>{s.removeGroup}</button></p>)}
      </div>
    );
  };

  return (
    <div className="grid max-w-3xl gap-4">
      <div className="text-sm text-slate-700">
        <p>{s.intro}</p>
        <p className="mt-1">{s.fixed}</p>
      </div>
      <Preview menu={menu} name={name} visible={visible} order={(g) => inOrder(g, locale, usualHere)} />

      <section aria-labelledby="menu-list" className={card}>
        <h2 id="menu-list" className="text-lg font-bold text-sea-900">{s.listTitle}</h2>
        <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
          {menu.map((entry, i) => (
            <li key={entryId(entry)} data-menu-entry={entryId(entry)}>
              {row(entry, i, menu.length)}
              {form(entry)}
              {isGroup(entry) && (
                <div id={`links-${entryId(entry)}`} hidden={open !== entryId(entry)} className="mb-3 ml-1.5 border-l-2 border-sea-100 pl-3">
                  <ul className="divide-y divide-slate-100">
                    {inOrder(entry, locale, usualHere).map((l, j, all) => <li key={l.slug} data-menu-entry={l.slug}>{row(l, j, all.length, entry)}{form(l, entry)}</li>)}
                  </ul>
                  {entry.items.length > 1 && (entry.own
                    ? <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600">{s.ownOrder} <button type="button" className={buttonSecondary} onClick={() => edit(entryId(entry), { own: false })}>{s.sort}</button></p>
                    : <p className="mt-2 text-xs text-slate-600">{s.sorted}</p>)}
                </div>
              )}
            </li>
          ))}
        </ul>
        <p role="status" className="sr-only">{said}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} disabled={menu.length >= mostEntries} onClick={addGroup}>{s.addGroup}</button>
          <button type="button" className={buttonSecondary} disabled={!Object.keys(saveMenu(menu)).length}
            onClick={() => {
              setEditing(null);
              setMenu(originalMenu());
              if (Object.keys(saveMenu(saved)).length) feedback.ok(s.originalReady);
            }}>{s.original}</button>
        </div>
      </section>

      <div className={unsaved ? "sticky bottom-0 z-10 -mx-4 border-t border-slate-200 bg-white px-4 py-3 shadow-[0_-4px_12px_rgb(0_0_0/0.08)] lg:mx-0 lg:rounded-t-lg" : ""}>
        {unsaved && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm font-semibold text-slate-700">{s.unsaved}</p>
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => { setEditing(null); update(saved); }}>{s.undo}</button>
            <button type="button" className={buttonPrimary} disabled={busy} onClick={() => void save()} data-menu-save>{s.save}</button>
          </div>
        )}
        {feedback.node}
      </div>
    </div>
  );
}

/** The top of the site with the menu as it stands in the editor. */
function Preview({ menu, name, visible, order }: { menu: Menu; name: (e: MenuEntry) => string; visible: (l: MenuLink) => boolean; order: (g: MenuGroup) => MenuLink[] }) {
  const { t } = useAdmin();
  const s = t.admin.menuEditor;
  const [open, setOpen] = useState<string | null>(null);
  const top = menu.filter((e) => (isGroup(e) ? !e.hidden && e.items.some(visible) : visible(e)));
  // Links kept for phones aren't along the top on a computer.
  const count = top.filter((e) => (isGroup(e) ? e.items.some((l) => visible(l) && l.only !== "phone") : e.only !== "phone")).length;
  const shown = top.find((e): e is MenuGroup => isGroup(e) && e.group === open);
  const pill = "rounded-full px-3 py-1.5 text-left text-sm font-semibold";
  return (
    <section aria-labelledby="menu-preview" data-menu-preview>
      <h2 id="menu-preview" className="text-lg font-bold text-sea-900">{s.previewTitle}</h2>
      <div className="mt-2 rounded-lg bg-sea-900 p-2 text-white">
        <ul className="flex flex-wrap gap-1">
          {top.map((e) => (
            <li key={entryId(e)} className="min-w-0">
              {isGroup(e) ? (
                <button type="button" aria-expanded={open === e.group} onClick={() => setOpen(open === e.group ? null : e.group)} className={`${pill} flex items-center gap-1 wrap-anywhere hover:bg-sea-800 aria-expanded:bg-sea-800`}>
                  <span className="min-w-0">{name(e)}</span><Icon d={chevron} className={`h-3.5 w-3.5 shrink-0 ${open === e.group ? "rotate-180" : ""}`} />
                </button>
              ) : <span className={`${pill} block wrap-anywhere`}>{name(e)}</span>}
            </li>
          ))}
        </ul>
        {shown && <ul className="mt-2 rounded-xl bg-white p-2 text-sea-900">{order(shown).filter(visible).map((l) => <li key={l.slug} className="flex items-center gap-3 px-2 py-1 text-sm font-semibold"><MenuIcon nav={l.nav} small /><span className="min-w-0 wrap-anywhere">{name(l)}</span></li>)}</ul>}
      </div>
      {count > comfortableTop
        ? <p role="status" className="mt-2 rounded-md bg-alert-100 p-2 text-sm text-alert-700">{format(s.tooMany, { count, most: comfortableTop })}</p>
        : <p className="mt-1 text-xs text-slate-600">{s.previewNote}</p>}
    </section>
  );
}
