"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { BUSINESS_IMAGES_BUCKET, businessImageUrl } from "@/components/business/shared";
import { fieldLabel, formatDay } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import { layoutConfig, asLayout, type PageItem } from "@/lib/business/layouts";
import { has, UNLIMITED, type Feature } from "@/lib/business/model";
import { format } from "@/lib/i18n";
import { imageExtension, imageProblem } from "@/lib/marketplace/model";
import { cleanImage } from "@/lib/images";
import { getSupabase } from "@/lib/supabase/client";

interface Rows {
  services: PageItem[];
  offers: { id: string; title: string; details: string | null; valid_from: string | null; valid_until: string | null }[];
  images: { id: string; storage_path: string; alt_text: string | null; position: number }[];
}

/** Services, offers and gallery. Each needs the matching plan feature; the database enforces limits. */
export function ContentPanel({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const [rows, setRows] = useState<Rows | null>(null);
  const [error, setError] = useState<string | null>(null);
  const c = ctx.t.business.content;
  const orgId = ctx.org.id;
  const layout = asLayout(ctx.org.category?.page_layout);
  const labels = ctx.t.business.layouts[layout];

  const load = useCallback(async () => {
    const [services, offers, images] = await Promise.all([
      supabase.from("business_services").select("id, name, description, price_text, section, image_path").eq("organisation_id", orgId).order("position").order("created_at"),
      supabase.from("business_offers").select("id, title, details, valid_from, valid_until").eq("organisation_id", orgId).order("created_at"),
      supabase.from("business_images").select("id, storage_path, alt_text, position").eq("organisation_id", orgId).order("position"),
    ]);
    setRows({
      services: (services.data ?? []) as Rows["services"],
      offers: (offers.data ?? []) as Rows["offers"],
      images: (images.data ?? []) as Rows["images"],
    });
  }, [supabase, orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!rows) return <p className="text-slate-600">{ctx.t.admin.common.loading}</p>;

  async function run(op: PromiseLike<{ error: unknown }>) {
    setError(null);
    const { error: err } = await op;
    if (err) setError(errorText(err));
    await load();
    return !err;
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-md bg-alert-100 p-3 text-sm text-alert-700">{error}</p>}

      <Section ctx={ctx} feature="services" title={labels.items} used={rows.services.length}>
        {"note" in labels && <p className="text-sm text-slate-600">{labels.note}</p>}
        <ul className="divide-y divide-slate-100">
          {rows.services.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
              {s.image_path && (
                // eslint-disable-next-line @next/next/no-img-element -- business photo from storage
                <img src={businessImageUrl(supabase, s.image_path)} alt="" className="h-16 w-16 rounded object-cover" />
              )}
              <div className="min-w-0 flex-1">
                {s.section && <p className="text-xs font-semibold uppercase text-slate-500">{s.section}</p>}
                <p className="font-semibold">{s.name}</p>
                {s.description && <p className="text-sm text-slate-600">{s.description}</p>}
                {s.price_text && <p className="text-sm font-semibold text-teal-700">{s.price_text}</p>}
              </div>
              <button type="button" className={buttonSecondary}
                onClick={async () => {
                  if (await run(supabase.from("business_services").delete().eq("id", s.id)) && s.image_path) {
                    await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([s.image_path]);
                  }
                }}>{c.delete}</button>
            </li>
          ))}
        </ul>
        <ServiceForm ctx={ctx} onError={setError} onAdd={(row) => run(supabase.from("business_services").insert({ ...row, organisation_id: orgId, position: rows.services.length }))} />
      </Section>

      <Section ctx={ctx} feature="offers" title={c.offers} used={rows.offers.length}>
        <ul className="space-y-2">
          {rows.offers.map((o) => (
            <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-sand-100 p-3">
              <div>
                <p className="font-semibold">{o.title}</p>
                {o.details && <p className="text-sm text-slate-700">{o.details}</p>}
                {(o.valid_from || o.valid_until) && (
                  <p className="text-xs text-slate-600">{formatDay(o.valid_from, ctx.locale)} – {formatDay(o.valid_until, ctx.locale)}</p>
                )}
              </div>
              <button type="button" className={buttonSecondary}
                onClick={() => void run(supabase.from("business_offers").delete().eq("id", o.id))}>{c.delete}</button>
            </li>
          ))}
        </ul>
        <OfferForm ctx={ctx} onAdd={(row) => run(supabase.from("business_offers").insert({ ...row, organisation_id: orgId }))} />
      </Section>

      <Section ctx={ctx} feature="gallery" title={c.gallery} used={rows.images.length}>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {rows.images.map((img) => (
            <li key={img.id} className="space-y-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- business photo from storage */}
              <img src={businessImageUrl(supabase, img.storage_path)} alt={img.alt_text ?? ""} className="aspect-square w-full rounded object-cover" />
              <button type="button" className={buttonSecondary}
                onClick={async () => {
                  if (await run(supabase.from("business_images").delete().eq("id", img.id))) {
                    await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([img.storage_path]);
                  }
                }}>{c.delete}</button>
            </li>
          ))}
        </ul>
        <PhotoForm ctx={ctx} position={rows.images.length} onDone={load} onError={setError} />
      </Section>
    </div>
  );
}

function Section({ ctx, feature, title, used, children }: {
  ctx: OrgContext; feature: Feature; title: string; used: number; children: React.ReactNode;
}) {
  const c = ctx.t.business.content;
  const limit = ctx.ent[feature];
  return (
    <section className="rounded-xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-bold text-sea-900">{title}</h3>
        {limit !== undefined && limit < UNLIMITED && <p className="text-sm text-slate-600">{format(c.used, { used, limit })}</p>}
      </div>
      {has(ctx.ent, feature) ? (
        <div className="mt-3 space-y-3">
          {used === 0 && <p className="text-sm text-slate-600">{c.empty}</p>}
          {children}
        </div>
      ) : (
        <p className="mt-2 text-sm text-slate-600">{format(c.locked, { plan: ctx.planFor(feature) })}</p>
      )}
    </section>
  );
}

function ServiceForm({ ctx, onAdd, onError }: {
  ctx: OrgContext; onAdd: (row: Record<string, string | null>) => Promise<boolean>; onError: (m: string | null) => void;
}) {
  const supabase = getSupabase()!;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [section, setSection] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const c = ctx.t.business.content;
  const e = ctx.t.business.editor.errors;
  const layout = asLayout(ctx.org.category?.page_layout);
  const config = layoutConfig(layout);
  const labels = ctx.t.business.layouts[layout];
  const prices = has(ctx.ent, "prices");
  // Item photos use the gallery allowance, like the gallery itself.
  const photos = config.cards && has(ctx.ent, "gallery");
  return (
    <form
      className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-3"
      onSubmit={async (ev) => {
        ev.preventDefault();
        onError(null);
        let imagePath: string | null = null;
        if (photos && file) {
          if (imageProblem({ type: file.type, size: 0 })) return onError(e.uploadType);
          setBusy(true);
          const clean = await cleanImage(file);
          const problem = clean ? imageProblem(clean) : "type";
          if (!clean || problem) {
            setBusy(false);
            return onError(problem === "size" ? e.uploadSize : e.uploadType);
          }
          imagePath = `${ctx.org.id}/item-${crypto.randomUUID()}.${imageExtension(clean.type)}`;
          const stored = await supabase.storage.from(BUSINESS_IMAGES_BUCKET).upload(imagePath, clean, { contentType: clean.type, upsert: false });
          if (stored.error) {
            setBusy(false);
            return onError(e.uploadFailed);
          }
        }
        const ok = await onAdd({
          name: name.trim(), description: description.trim() || null, price_text: prices ? price.trim() || null : null,
          section: config.grouped ? section.trim() || null : null, image_path: imagePath,
        });
        setBusy(false);
        if (!ok && imagePath) await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([imagePath]);
        if (ok) {
          setName("");
          setDescription("");
          setPrice("");
          setFile(null);
        }
      }}
    >
      {config.grouped && (
        <label className={fieldLabel}>
          {c.section}
          <input value={section} onChange={(ev) => setSection(ev.target.value)} maxLength={60} className={inputClass} aria-describedby="section-hint" />
          <span id="section-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{c.sectionHint}</span>
        </label>
      )}
      <label className={fieldLabel}>{labels.item}<input value={name} onChange={(ev) => setName(ev.target.value)} maxLength={120} className={inputClass} /></label>
      <label className={fieldLabel}>{c.serviceDescription}<input value={description} onChange={(ev) => setDescription(ev.target.value)} maxLength={500} className={inputClass} /></label>
      {prices && (
        <label className={fieldLabel}>
          {c.servicePrice}
          <input value={price} onChange={(ev) => setPrice(ev.target.value)} maxLength={60} className={inputClass} aria-describedby="price-hint" />
          <span id="price-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{c.servicePriceHint}</span>
        </label>
      )}
      {photos && (
        <label className={fieldLabel}>
          {c.itemPhoto}
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(ev) => setFile(ev.target.files?.[0] ?? null)} className="mt-1 block text-sm" />
        </label>
      )}
      <div className="sm:col-span-3"><button type="submit" className={buttonPrimary} disabled={name.trim().length < 2 || busy}>{labels.add}</button></div>
    </form>
  );
}

function OfferForm({ ctx, onAdd }: { ctx: OrgContext; onAdd: (row: Record<string, string | null>) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const c = ctx.t.business.content;
  return (
    <form
      className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await onAdd({ title: title.trim(), details: details.trim() || null, valid_from: from || null, valid_until: until || null });
        if (ok) {
          setTitle("");
          setDetails("");
          setFrom("");
          setUntil("");
        }
      }}
    >
      <label className={fieldLabel}>{c.offerTitle}<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={inputClass} /></label>
      <label className={fieldLabel}>{c.offerDetails}<input value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} className={inputClass} /></label>
      <label className={fieldLabel}>{c.validFrom}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} /></label>
      <label className={fieldLabel}>{c.validUntil}<input type="date" value={until} min={from || undefined} onChange={(e) => setUntil(e.target.value)} className={inputClass} /></label>
      <div className="sm:col-span-2"><button type="submit" className={buttonPrimary} disabled={title.trim().length < 3}>{c.addOffer}</button></div>
    </form>
  );
}

function PhotoForm({ ctx, position, onDone, onError }: {
  ctx: OrgContext; position: number; onDone: () => Promise<void>; onError: (m: string | null) => void;
}) {
  const supabase = getSupabase()!;
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const c = ctx.t.business.content;
  const e = ctx.t.business.editor.errors;
  return (
    <form
      className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-2"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (!file) return;
        onError(null);
        if (imageProblem({ type: file.type, size: 0 })) return onError(e.uploadType);
        setBusy(true);
        const clean = await cleanImage(file);
        const problem = clean ? imageProblem(clean) : "type";
        if (!clean || problem) {
          setBusy(false);
          return onError(problem === "size" ? e.uploadSize : e.uploadType);
        }
        const path = `${ctx.org.id}/gallery-${crypto.randomUUID()}.${imageExtension(clean.type)}`;
        const stored = await supabase.storage.from(BUSINESS_IMAGES_BUCKET).upload(path, clean, { contentType: clean.type, upsert: false });
        if (stored.error) {
          setBusy(false);
          return onError(e.uploadFailed);
        }
        const { error } = await supabase.from("business_images").insert({ organisation_id: ctx.org.id, storage_path: path, alt_text: alt.trim() || null, position });
        if (error) {
          await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([path]);
          onError(errorText(error));
        } else {
          setAlt("");
          setFile(null);
        }
        setBusy(false);
        await onDone();
      }}
    >
      <label className={fieldLabel}>
        {c.addPhoto}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(ev) => setFile(ev.target.files?.[0] ?? null)} className="mt-1 block text-sm" />
      </label>
      <label className={fieldLabel}>{c.altText}<input value={alt} onChange={(ev) => setAlt(ev.target.value)} maxLength={200} className={inputClass} /></label>
      <div className="sm:col-span-2"><button type="submit" className={buttonPrimary} disabled={!file || busy}>{c.add}</button></div>
    </form>
  );
}
