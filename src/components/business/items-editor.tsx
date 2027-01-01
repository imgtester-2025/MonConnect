"use client";

import { useId, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { ItemExtras } from "@/components/business/page-items";
import { BUSINESS_IMAGES_BUCKET, businessImageUrl } from "@/components/business/shared";
import { fieldLabel } from "@/components/marketplace/shared";
import {
  availabilities, dietaryTags, featureLines, groupItems, layoutConfig, listConfigs, listsFor, moveInOrder,
  type DietaryTag, type ItemField, type ItemList, type PageItem, type PageLayout,
} from "@/lib/business/layouts";
import { has } from "@/lib/business/model";
import { format } from "@/lib/i18n";
import { cleanImage } from "@/lib/images";
import { imageExtension, imageProblem } from "@/lib/marketplace/model";
import { getSupabase } from "@/lib/supabase/client";

export type Run = (op: PromiseLike<{ error: unknown }>) => Promise<boolean>;

interface ListProps {
  ctx: OrgContext;
  layout: PageLayout;
  /** All of the business's items, so a move can save the whole page's order. */
  items: PageItem[];
  /** The list being edited, or null on plans where the page has just one. */
  list: ItemList | null;
  run: Run;
  onError: (m: string | null) => void;
}

export const smallButton = "rounded border border-slate-300 bg-white px-2 py-1 text-sm hover:bg-slate-50 disabled:opacity-40";

/** The owner's view of one list: add, edit, delete, reorder, and rename its categories. */
export function ItemListEditor({ ctx, layout, items, list, run, onError }: ListProps) {
  const supabase = getSupabase()!;
  const [editing, setEditing] = useState<string | null>(null);
  const s = ctx.t.business.tailored;
  const mine = list ? items.filter((i) => i.list === list) : items;
  const groups = groupItems(mine);

  // Without separate lists the whole page counts as one, whatever each item was filed under.
  const placed = list ? items : items.map((i) => ({ ...i, list: "services" as const }));
  const target = (section: string) => ({ list: list ?? ("services" as const), section });
  const mover = (move: Parameters<typeof moveInOrder>[2], name: string) => ([-1, 1] as const).map((by) => {
    const order = moveInOrder(placed, layout, move, by);
    return (
      <button key={by} type="button" className={smallButton} disabled={!order} aria-label={format(by < 0 ? s.up : s.down, { name })}
        onClick={() => order && void run(supabase.rpc("business_items_order", { p_org: ctx.org.id, p_items: order }))}>
        <span aria-hidden="true">{by < 0 ? "↑" : "↓"}</span>
      </button>
    );
  });

  async function remove(item: PageItem) {
    if (await run(supabase.from("business_services").delete().eq("id", item.id)) && item.image_path) {
      await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([item.image_path]);
    }
  }

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.section ?? "_"} data-category={g.section ?? undefined}>
          {(g.section || groups.length > 1) && (
            <SectionHeading name={g.section} t={ctx.t} mover={g.section ? mover(target(g.section), g.section) : null}
              onRename={(to) => run(supabase.from("business_services").update({ section: to }).eq("organisation_id", ctx.org.id).in("id", g.items.map((i) => i.id)))} />
          )}
          <ul className="divide-y divide-slate-100">
            {g.items.map((item) => (
              <li key={item.id} className="py-2" data-item={item.name}>
                {editing === item.id ? (
                  <ItemForm ctx={ctx} layout={layout} items={items} list={list} item={item} run={run} onError={onError} onClose={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-wrap items-start gap-3">
                    {item.image_path && (
                      // eslint-disable-next-line @next/next/no-img-element -- business photo from storage
                      <img src={businessImageUrl(supabase, item.image_path)} alt="" className="h-16 w-16 rounded object-cover" />
                    )}
                    <div className="min-w-40 flex-1">
                      <p className="font-semibold">{item.name}</p>
                      {item.description && <p className="text-sm text-slate-600">{item.description}</p>}
                      {item.price_text && <p className="text-sm font-semibold text-teal-700">{item.price_text}</p>}
                      {list && <ItemExtras item={item} t={ctx.t} />}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {mover({ id: item.id }, item.name)}
                      <button type="button" className={smallButton} aria-label={format(s.editTitle, { name: item.name })} onClick={() => setEditing(item.id)}>{s.edit}</button>
                      <button type="button" className={smallButton} aria-label={format(s.remove, { name: item.name })} onClick={() => void remove(item)}>{ctx.t.business.content.delete}</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="border-t border-slate-200 pt-3">
        <ItemForm ctx={ctx} layout={layout} items={items} list={list} run={run} onError={onError} />
      </div>
    </div>
  );
}

function SectionHeading({ name, t, mover, onRename }: {
  name: string | null; t: OrgContext["t"]; mover: React.ReactNode; onRename: (to: string) => Promise<boolean>;
}) {
  const s = t.business.tailored;
  const [value, setValue] = useState<string | null>(null);
  if (value !== null && name) {
    return (
      <form className="flex flex-wrap items-end gap-2 border-b border-slate-200 pb-2" onSubmit={async (ev) => {
        ev.preventDefault();
        if (await onRename(value.trim())) setValue(null);
      }}>
        <label className={fieldLabel}>{format(s.renameTo, { name })}<input value={value} onChange={(ev) => setValue(ev.target.value)} maxLength={60} className={inputClass} /></label>
        <button type="submit" className={buttonPrimary} disabled={!value.trim()}>{s.rename}</button>
        <button type="button" className={buttonSecondary} onClick={() => setValue(null)}>{s.cancel}</button>
      </form>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1">
      <h4 className="font-semibold text-sea-800">{name ?? s.uncategorised}</h4>
      {name && <div className="flex gap-1">{mover}<button type="button" className={smallButton} onClick={() => setValue(name)}>{s.rename}<span className="sr-only"> {name}</span></button></div>}
    </div>
  );
}

const blank = {
  name: "", description: "", price: "", section: "", features: "", availability: "", duration: "", sleeps: "",
  dietary: [] as DietaryTag[], featured: false,
};

function formFrom(item?: PageItem): typeof blank {
  if (!item) return blank;
  return {
    name: item.name, description: item.description ?? "", price: item.price_text ?? "", section: item.section ?? "",
    features: item.features.join("\n"), availability: item.availability ?? "", duration: item.duration_text ?? "",
    sleeps: item.sleeps ? String(item.sleeps) : "", dietary: item.dietary, featured: item.featured,
  };
}

/** Adds an item, or edits one. The fields follow the list; on other plans, the page's layout. */
function ItemForm({ ctx, layout, items, list, item, run, onError, onClose }: ListProps & { item?: PageItem; onClose?: () => void }) {
  const supabase = getSupabase()!;
  const id = useId();
  const [form, setForm] = useState(() => formFrom(item));
  const [showIn, setShowIn] = useState(list);
  const [file, setFile] = useState<File | null>(null);
  const [dropPhoto, setDropPhoto] = useState(false);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const c = ctx.t.business.content;
  const s = ctx.t.business.tailored;
  const e = ctx.t.business.editor.errors;
  const config = layoutConfig(layout);
  const labels = list ? s.lists[list] : ctx.t.business.layouts[layout];
  const fields: ItemField[] = list ? listConfigs[list].fields : [...(config.grouped ? ["section" as const] : []), ...(config.cards ? ["photo" as const] : [])];
  const prices = has(ctx.ent, "prices");
  // Item photos use the gallery allowance, like the gallery itself.
  const photos = fields.includes("photo") && has(ctx.ent, "gallery");
  const sections = [...new Set(items.filter((i) => !list || i.list === list).map((i) => i.section).filter((x): x is string => Boolean(x)))];
  const set = <K extends keyof typeof blank>(key: K, value: (typeof blank)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const hint = (key: string, text: string) => <span id={`${id}-${key}`} className="mt-0.5 block text-xs font-normal text-slate-500">{text}</span>;

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    onError(null);
    setBusy(true);
    let uploaded: string | null = null;
    if (photos && file) {
      const clean = imageProblem({ type: file.type, size: 0 }) ? null : await cleanImage(file);
      const problem = clean ? imageProblem(clean) : "type";
      if (!clean || problem) {
        setBusy(false);
        return onError(problem === "size" ? e.uploadSize : e.uploadType);
      }
      uploaded = `${ctx.org.id}/item-${crypto.randomUUID()}.${imageExtension(clean.type)}`;
      const stored = await supabase.storage.from(BUSINESS_IMAGES_BUCKET).upload(uploaded, clean, { contentType: clean.type, upsert: false });
      if (stored.error) {
        setBusy(false);
        return onError(e.uploadFailed);
      }
    }
    // Only what this form shows is sent, so hidden details are never lost or refused.
    const row: Record<string, unknown> = { name: form.name.trim(), description: form.description.trim() || null };
    if (prices) row.price_text = form.price.trim() || null;
    if (fields.includes("section")) row.section = form.section.trim() || null;
    if (fields.includes("features")) row.features = featureLines(form.features);
    if (fields.includes("availability")) row.availability = form.availability || null;
    if (fields.includes("duration")) row.duration_text = form.duration.trim() || null;
    if (fields.includes("sleeps")) row.sleeps = form.sleeps ? Number(form.sleeps) : null;
    if (fields.includes("dietary")) row.dietary = form.dietary;
    if (fields.includes("featured")) row.featured = form.featured;
    if (showIn) row.list = showIn;
    if (uploaded || dropPhoto) row.image_path = uploaded;
    const ok = await run(item
      ? supabase.from("business_services").update(row).eq("id", item.id)
      : supabase.from("business_services").insert({ ...row, organisation_id: ctx.org.id, position: Math.max(-1, ...items.map((i) => i.position)) + 1 }));
    const unused = ok ? (uploaded || dropPhoto ? item?.image_path : null) : uploaded;
    if (unused) await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([unused]);
    setBusy(false);
    if (!ok) return;
    if (onClose) return onClose();
    // The category stays, ready for the next item in it.
    setForm({ ...blank, section: form.section });
    setFile(null);
    setRound((n) => n + 1);
  }

  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(ev) => void save(ev)} data-item-form={item ? "edit" : (list ?? "main")}>
      <p className="font-semibold text-sea-900 sm:col-span-2">{item ? format(s.editTitle, { name: item.name }) : labels.add}</p>
      <label className={fieldLabel}>{labels.item}<input value={form.name} onChange={(ev) => set("name", ev.target.value)} maxLength={120} className={inputClass} /></label>
      {fields.includes("section") && (
        <label className={fieldLabel}>
          {list ? s.section : c.section}
          <input value={form.section} onChange={(ev) => set("section", ev.target.value)} maxLength={60} list={`${id}-sections`} className={inputClass} aria-describedby={`${id}-section`} />
          <datalist id={`${id}-sections`}>{sections.map((x) => <option key={x} value={x} />)}</datalist>
          {hint("section", list ? s.sectionHint : c.sectionHint)}
        </label>
      )}
      {prices && (
        <label className={fieldLabel}>
          {c.servicePrice}
          <input value={form.price} onChange={(ev) => set("price", ev.target.value)} maxLength={60} className={inputClass} aria-describedby={`${id}-price`} />
          {hint("price", list ? s.priceHints[list] : c.servicePriceHint)}
        </label>
      )}
      {fields.includes("availability") && (
        <label className={fieldLabel}>
          {s.availability}
          <select value={form.availability} onChange={(ev) => set("availability", ev.target.value)} className={inputClass}>
            <option value="">{s.availabilityNone}</option>
            {availabilities.map((a) => <option key={a} value={a}>{s.availabilities[a]}</option>)}
          </select>
        </label>
      )}
      {fields.includes("duration") && (
        <label className={fieldLabel}>
          {s.duration}
          <input value={form.duration} onChange={(ev) => set("duration", ev.target.value)} maxLength={60} className={inputClass} aria-describedby={`${id}-duration`} />
          {hint("duration", s.durationHint)}
        </label>
      )}
      {fields.includes("sleeps") && (
        <label className={fieldLabel}>{s.sleeps}<input type="number" min={1} max={50} value={form.sleeps} onChange={(ev) => set("sleeps", ev.target.value)} className={inputClass} /></label>
      )}
      <label className={`${fieldLabel} sm:col-span-2`}>{c.serviceDescription}<input value={form.description} onChange={(ev) => set("description", ev.target.value)} maxLength={500} className={inputClass} /></label>
      {fields.includes("features") && (
        <label className={`${fieldLabel} sm:col-span-2`}>
          {s.features}
          <textarea value={form.features} onChange={(ev) => set("features", ev.target.value)} rows={4} maxLength={1300} className={inputClass} aria-describedby={`${id}-features`} />
          {hint("features", s.featuresHint)}
        </label>
      )}
      {fields.includes("dietary") && (
        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium text-slate-800">{s.dietary}</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {dietaryTags.map((d) => (
              <label key={d} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.dietary.includes(d)}
                  onChange={(ev) => set("dietary", ev.target.checked ? [...form.dietary, d] : form.dietary.filter((x) => x !== d))} />
                {s.dietaryTags[d]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {photos && (
        <div className="space-y-1">
          <label className={fieldLabel}>
            {c.itemPhoto}
            <input key={round} type="file" accept="image/jpeg,image/png,image/webp" onChange={(ev) => setFile(ev.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" />
          </label>
          {item?.image_path && !file && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dropPhoto} onChange={(ev) => setDropPhoto(ev.target.checked)} />{s.removePhoto}</label>
          )}
        </div>
      )}
      {fields.includes("featured") && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.featured} onChange={(ev) => set("featured", ev.target.checked)} />{s.featured}</label>
      )}
      {item && list && (
        <label className={fieldLabel}>
          {s.move}
          <select value={showIn ?? list} onChange={(ev) => setShowIn(ev.target.value as ItemList)} className={inputClass}>
            {listsFor(layout, items).map((l) => <option key={l} value={l}>{s.lists[l].items}</option>)}
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className={buttonPrimary} disabled={form.name.trim().length < 2 || busy}>{item ? s.saveItem : labels.add}</button>
        {onClose && <button type="button" className={buttonSecondary} onClick={onClose}>{s.cancel}</button>}
      </div>
    </form>
  );
}
