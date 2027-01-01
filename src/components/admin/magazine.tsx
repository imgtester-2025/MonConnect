"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { SectionSwitch } from "@/components/admin/section-switch";
import { buttonPrimary, buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { format, getDictionary, locales, type Dictionary, type Locale } from "@/lib/i18n";
import { cleanImage } from "@/lib/images";
import {
  changedWords, coverUrl, editionStatuses, isEmail, ISLANDER_FLAG, ISLANDER_SLUG, MAGAZINE_COVERS_BUCKET, magazineWords, typedPence, webAddress, wordsFor,
  type EditionStatus, type MagazineWords,
} from "@/lib/magazine";
import { href } from "@/lib/routes";
import { socialAddress } from "@/lib/social";

interface Edition { id: string; volume: number; year: number; status: EditionStatus; due_month: string | null; cover_path: string | null }
interface Stockist { id: string; name: string; place: string; url: string | null }

const label = "block text-sm font-medium";
const danger = "text-sm font-semibold text-alert-700 underline";

/** Everything on The Islander's page, and the switch that shows it. */
export function AdminMagazine() {
  const { t, locale } = useAdmin();
  const a = t.magazine.admin;
  return (
    <>
      <SectionSwitch flag={ISLANDER_FLAG} name="islander" title={a.switchTitle} label={a.switchLabel} onText={a.switchOn} offText={a.switchOff}>
        <p className="mt-2"><Link href={href(locale as Locale, ISLANDER_SLUG)} className="font-semibold text-teal-700 underline">{a.view}</Link></p>
      </SectionSwitch>
      <Details />
      <MainPhoto />
      <Editions />
      <Stockists />
      <Wording />
    </>
  );
}

function Details() {
  const { supabase, t } = useAdmin();
  const a = t.magazine.admin;
  const feedback = useFeedback(t);
  const [f, setF] = useState<Record<"instagram" | "buy" | "email" | "price" | "en" | "cy", string> | null>(null);
  useEffect(() => {
    void supabase.from("magazine").select("instagram_url, buy_url, email, price_pence, about_en, about_cy").eq("id", 1).single().then(({ data: d, error }) => {
      if (error) return feedback.fail(error);
      setF({ instagram: d.instagram_url ?? "", buy: d.buy_url ?? "", email: d.email ?? "", price: d.price_pence === null ? "" : String(d.price_pence / 100), en: d.about_en ?? "", cy: d.about_cy ?? "" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  async function save() {
    if (!f) return;
    feedback.clear();
    const instagram = socialAddress("instagram", f.instagram);
    const buy = webAddress(f.buy);
    const price = typedPence(f.price);
    if (instagram === null) return feedback.fail(new Error(a.badInstagram));
    if (buy === null) return feedback.fail(new Error(a.badAddress));
    if (f.email.trim() && !isEmail(f.email.trim())) return feedback.fail(new Error(a.badEmail));
    if (price === undefined) return feedback.fail(new Error(a.badPrice));
    if ([f.en, f.cy].some((x) => x.trim() && x.trim().length < 10)) return feedback.fail(new Error(a.shortAbout));
    const { data, error } = await supabase.from("magazine")
      .update({ instagram_url: instagram || null, buy_url: buy || null, email: f.email.trim() || null, price_pence: price, about_en: f.en.trim() || null, about_cy: f.cy.trim() || null })
      .eq("id", 1).select("id");
    if (error || !data?.length) return feedback.fail(error ?? new Error(t.auth.genericError));
    setF({ ...f, instagram, buy });
    feedback.ok(t.admin.common.saved);
  }

  return (
    <form noValidate className={card} aria-labelledby="magazine-details-heading" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2 id="magazine-details-heading" className="text-lg font-bold text-sea-900">{a.detailsTitle}</h2>
      {f && (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={label}>{a.instagram}<input type="url" className={inputClass} maxLength={300} placeholder="https://www.instagram.com/" value={f.instagram} onChange={(e) => setF({ ...f, instagram: e.target.value })} /></label>
            <label className={label}>{a.buyUrl}<input type="url" className={inputClass} maxLength={300} placeholder="https://" value={f.buy} onChange={(e) => setF({ ...f, buy: e.target.value })} /></label>
            <label className={label}>{a.email}<input type="email" className={inputClass} maxLength={254} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
            <label className={label}>{a.price}<input inputMode="decimal" className={inputClass} maxLength={8} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
            <label className={`${label} sm:col-start-1`}>{a.aboutEn}<textarea rows={4} className={inputClass} maxLength={1500} value={f.en} onChange={(e) => setF({ ...f, en: e.target.value })} /></label>
            <label className={label}>{a.aboutCy}<textarea rows={4} lang="cy" className={inputClass} maxLength={1500} value={f.cy} onChange={(e) => setF({ ...f, cy: e.target.value })} /></label>
          </div>
          <button type="submit" className={`${buttonPrimary} mt-3`}>{t.admin.common.save}</button>
        </>
      )}
      {feedback.node}
    </form>
  );
}

/** The headings and other words on the page, in both languages. */
function Wording() {
  const { supabase, t } = useAdmin();
  const a = t.magazine.admin;
  const feedback = useFeedback(t);
  const [f, setF] = useState<Record<Locale, MagazineWords> | null>(null);
  const filled = (saved: unknown) => Object.fromEntries(locales.map((l) => [l, wordsFor(getDictionary(l), l, saved)])) as Record<Locale, MagazineWords>;
  useEffect(() => {
    void supabase.from("magazine").select("wording").eq("id", 1).single().then(({ data, error }) => (error ? feedback.fail(error) : setF(filled(data.wording))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  async function save() {
    if (!f) return;
    feedback.clear();
    const wording = Object.fromEntries(locales.map((l) => [l, changedWords(getDictionary(l), l, f[l])]));
    const { data, error } = await supabase.from("magazine").update({ wording }).eq("id", 1).select("id");
    if (error || !data?.length) return feedback.fail(error ?? new Error(t.auth.genericError));
    setF(filled(wording));
    feedback.ok(t.admin.common.saved);
  }

  return (
    <form className={card} aria-labelledby="magazine-wording-heading" data-magazine-wording onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2 id="magazine-wording-heading" className="text-lg font-bold text-sea-900">{a.wordingTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.wordingIntro}</p>
      <details className="mt-3 rounded-lg bg-slate-50 p-3">
        <summary className="cursor-pointer font-semibold text-sea-900">{a.wordingOpen}</summary>
        {f && magazineWords.map((k) => (
          <fieldset key={k} className="mt-4">
            <legend className="text-sm font-semibold text-sea-900">{a.words[k]}</legend>
            <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
              {locales.map((l) => (
                <label key={l} className="block text-xs text-slate-600">{l === "en" ? a.inEnglish : a.inWelsh}
                  <textarea rows={k === "independent" || k === "stockistsSoon" ? 3 : 1} lang={l} maxLength={300} className={`${inputClass} text-base`} value={f[l][k]} onChange={(e) => setF({ ...f, [l]: { ...f[l], [k]: e.target.value } })} />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <button type="submit" className={`${buttonPrimary} mt-3`} disabled={!f}>{t.admin.common.save}</button>
      </details>
      {feedback.node}
    </form>
  );
}

/** Uploads a clean copy of a picture into a folder of the bucket. Returns its path, or an error to show. */
async function store(supabase: SupabaseClient, folder: string, file: File, a: Dictionary["magazine"]["admin"]): Promise<{ path: string } | { problem: string }> {
  const clean = await cleanImage(file, { jpeg: true, max: 1400 });
  if (!clean) return { problem: a.badFile };
  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(MAGAZINE_COVERS_BUCKET).upload(path, clean, { contentType: clean.type, upsert: false });
  return error ? { problem: a.uploadFailed } : { path };
}

function PictureButton({ text, busy, onPick }: { text: string; busy: boolean; onPick: (file: File) => void }) {
  return (
    <label className={`${buttonSecondary} cursor-pointer focus-within:ring-2 focus-within:ring-teal-600`}>
      {text}
      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onPick(file);
      }} />
    </label>
  );
}

function MainPhoto() {
  const { supabase, t } = useAdmin();
  const a = t.magazine.admin;
  const feedback = useFeedback(t);
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void supabase.from("magazine").select("photo_path").eq("id", 1).single().then(({ data }) => setPath(data?.photo_path ?? null));
  }, [supabase]);

  /** With no file, takes the photo off. */
  async function change(file: File | null) {
    feedback.clear();
    setBusy(true);
    try {
      const stored = file ? await store(supabase, "page", file, a) : { path: null };
      if ("problem" in stored) return feedback.fail(new Error(stored.problem));
      const { error } = await supabase.from("magazine").update({ photo_path: stored.path }).eq("id", 1);
      const bucket = supabase.storage.from(MAGAZINE_COVERS_BUCKET);
      if (error) {
        if (stored.path) await bucket.remove([stored.path]);
        return feedback.fail(error);
      }
      setPath(stored.path);
      if (path && (await bucket.remove([path])).error) return feedback.fail(new Error(a.oldLeft));
      feedback.ok(a.photoSaved);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card} aria-labelledby="magazine-photo-heading">
      <h2 id="magazine-photo-heading" className="text-lg font-bold text-sea-900">{a.photoTitle}</h2>
      {!path && <p className="mt-2 text-sm text-slate-600">{a.noPhoto}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {path && <img src={coverUrl(supabase, path)} alt="" className="mt-3 max-h-48 max-w-full rounded-md" />}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <PictureButton text={path ? a.changePhoto : a.addPhoto} busy={busy} onPick={(file) => void change(file)} />
        {path && <button type="button" className={danger} disabled={busy} onClick={() => void change(null)}>{a.removePhoto}</button>}
      </div>
      {feedback.node}
    </section>
  );
}

/** A remove button that asks once more before anything goes. */
function Remove({ name, text, busy = false, onRemove }: { name: string; text: string; busy?: boolean; onRemove: () => void }) {
  const a = useAdmin().t.magazine.admin;
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={danger} disabled={busy} onClick={() => setAsking(true)}>{text}</button>;
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {format(a.confirmRemove, { name })}
      <button type="button" className={buttonPrimary} disabled={busy} onClick={() => { setAsking(false); onRemove(); }}>{a.remove}</button>
      <button type="button" className={buttonSecondary} onClick={() => setAsking(false)}>{a.keep}</button>
    </span>
  );
}

/** The first day of a month as the browser's month box gives it, "2027-02". */
const firstDay = (month: string) => (/^\d{4}-\d{2}$/.test(month) ? `${month}-01` : null);

/** When the next edition is expected, in case it changes. */
function DueMonth({ value, busy, onSave }: { value: string | null; busy: boolean; onSave: (day: string | null) => void }) {
  const { t } = useAdmin();
  const [month, setMonth] = useState(value?.slice(0, 7) ?? "");
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); onSave(firstDay(month)); }}>
      <label className={`${label} min-w-0`}>{t.magazine.admin.due}<input type="month" className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      <button type="submit" className={buttonSecondary} disabled={busy || firstDay(month) === value}>{t.admin.common.save}</button>
    </form>
  );
}

function Editions() {
  const { supabase, t } = useAdmin();
  const a = t.magazine.admin;
  const m = t.magazine;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Edition[]>([]);
  const [busy, setBusy] = useState(false);
  const blank = { volume: "", year: "", due: "" };
  const [f, setF] = useState(blank);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("magazine_editions").select("id, volume, year, status, due_month, cover_path").order("volume", { ascending: false });
    if (error) return feedback.fail(error);
    setRows(data as Edition[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);
  const bucket = () => supabase.storage.from(MAGAZINE_COVERS_BUCKET);

  async function run(work: () => Promise<void>) {
    feedback.clear();
    setBusy(true);
    try {
      await work();
      await load();
    } finally {
      setBusy(false);
    }
  }
  const change = async (id: string, patch: Partial<Edition>) => (await supabase.from("magazine_editions").update(patch).eq("id", id)).error;

  const saveCover = (e: Edition, file: File) => run(async () => {
    const stored = await store(supabase, e.id, file, a);
    if ("problem" in stored) return feedback.fail(new Error(stored.problem));
    const { path } = stored;
    const error = await change(e.id, { cover_path: path });
    if (error) {
      await bucket().remove([path]);
      return feedback.fail(error);
    }
    if (e.cover_path && (await bucket().remove([e.cover_path])).error) return feedback.fail(new Error(a.oldLeft));
    feedback.ok(a.coverSaved);
  });
  // The file goes first, so a cover the publisher wants down can't stay at its old address.
  const removeCover = (e: Edition) => run(async () => {
    const error = (await bucket().remove([e.cover_path!])).error ?? (await change(e.id, { cover_path: null }));
    if (error) feedback.fail(error);
    else feedback.ok(a.coverRemoved);
  });
  const remove = (e: Edition) => run(async () => {
    const error = (e.cover_path ? (await bucket().remove([e.cover_path])).error : null) ?? (await supabase.from("magazine_editions").delete().eq("id", e.id)).error;
    if (error) feedback.fail(error);
    else feedback.ok(a.removed);
  });
  const setStatus = (e: Edition, status: EditionStatus) => run(async () => {
    const error = await change(e.id, { status });
    if (error) feedback.fail(error);
    else feedback.ok(t.admin.common.saved);
  });
  const saveDue = (e: Edition, due_month: string | null) => run(async () => {
    const error = await change(e.id, { due_month });
    if (error) feedback.fail(error);
    else feedback.ok(t.admin.common.saved);
  });
  const add = () => run(async () => {
    const { error } = await supabase.from("magazine_editions").insert({ volume: Number(f.volume), year: Number(f.year), due_month: firstDay(f.due) });
    if (error) return feedback.fail(error);
    setF(blank);
    feedback.ok(t.admin.common.saved);
  });

  return (
    <section className={card} aria-labelledby="magazine-editions-heading">
      <h2 id="magazine-editions-heading" className="text-lg font-bold text-sea-900">{a.editionsTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.editionsIntro}</p>
      {feedback.node}
      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((e) => {
          const name = format(m.volume, { volume: e.volume });
          return (
            <li key={e.id} className="flex flex-wrap items-start gap-3 py-3" data-admin-edition={e.volume}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {e.cover_path && <img src={coverUrl(supabase, e.cover_path)} alt="" className="h-24 w-20 shrink-0 rounded bg-slate-100 object-contain" />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sea-900">{name}, {e.year}</p>
                <label className={`${label} mt-1 max-w-xs`}>{a.status}
                  <select className={inputClass} value={e.status} disabled={busy} onChange={(x) => void setStatus(e, x.target.value as EditionStatus)}>
                    {editionStatuses.map((s) => <option key={s} value={s}>{{ coming: m.soon, in_shops: m.inShops, sold_out: m.soldOut, past: m.past }[s]}</option>)}
                  </select>
                </label>
                {e.status === "coming" && <DueMonth key={e.due_month} value={e.due_month} busy={busy} onSave={(due_month) => void saveDue(e, due_month)} />}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <PictureButton text={e.cover_path ? a.changeCover : a.addCover} busy={busy} onPick={(file) => void saveCover(e, file)} />
                  {e.cover_path && <button type="button" className={danger} disabled={busy} onClick={() => void removeCover(e)}>{a.removeCover}</button>}
                  <Remove name={name} text={a.remove} busy={busy} onRemove={() => void remove(e)} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <details className="mt-3 rounded-lg bg-slate-50 p-3">
        <summary className="cursor-pointer font-semibold text-sea-900">{a.addEdition}</summary>
        <form className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <label className={label}>{a.volume}<input type="number" min={1} max={200} required className={inputClass} value={f.volume} onChange={(e) => setF({ ...f, volume: e.target.value })} /></label>
          <label className={label}>{a.year}<input type="number" min={2000} max={2200} required className={inputClass} value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} /></label>
          <label className={label}>{a.due}<input type="month" className={inputClass} value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
          <div><button type="submit" className={buttonPrimary} disabled={busy}>{a.add}</button></div>
        </form>
      </details>
    </section>
  );
}

function Stockists() {
  const { supabase, t } = useAdmin();
  const a = t.magazine.admin;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Stockist[] | null>(null);
  const blank = { name: "", place: "", url: "" };
  const [f, setF] = useState(blank);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("magazine_stockists").select("id, name, place, url").order("place").order("name");
    if (error) return feedback.fail(error);
    setRows(data as Stockist[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function add() {
    feedback.clear();
    const url = webAddress(f.url);
    if (url === null) return feedback.fail(new Error(a.badAddress));
    const { error } = await supabase.from("magazine_stockists").insert({ name: f.name.trim(), place: f.place.trim(), url: url || null });
    if (error) return feedback.fail(error);
    setF(blank);
    feedback.ok(t.admin.common.saved);
    await load();
  }
  async function remove(id: string) {
    feedback.clear();
    const { error } = await supabase.from("magazine_stockists").delete().eq("id", id);
    if (error) return feedback.fail(error);
    feedback.ok(a.removed);
    await load();
  }

  return (
    <section className={card} aria-labelledby="magazine-stockists-heading">
      <h2 id="magazine-stockists-heading" className="text-lg font-bold text-sea-900">{a.stockistsTitle}</h2>
      {rows?.length === 0 && <p className="mt-2 text-sm text-slate-600">{a.noStockists}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {rows?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words"><span className="font-semibold">{s.name}</span>, {s.place}{s.url && <span className="block break-all text-xs text-slate-500">{s.url}</span>}</span>
            <Remove name={s.name} text={a.remove} onRemove={() => void remove(s.id)} />
          </li>
        ))}
      </ul>
      <form noValidate className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <label className={label}>{a.shopName}<input className={inputClass} maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className={label}>{a.shopPlace}<input className={inputClass} maxLength={120} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></label>
        <label className={label}>{a.shopUrl}<input type="url" className={inputClass} maxLength={300} placeholder="https://" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></label>
        <div><button type="submit" className={buttonPrimary} disabled={f.name.trim().length < 2 || f.place.trim().length < 2}>{a.add}</button></div>
      </form>
      {feedback.node}
    </section>
  );
}
