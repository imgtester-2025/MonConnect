"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { AD_CREATIVES_BUCKET, businessHref, manageHref } from "@/components/business/shared";
import { fieldLabel, localName, type Named } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import {
  advertFont, advertSizes, advertThemes, drawAdvert, emptyAdvert, maxHeadline, openPhoto, sendAdvert, standardSpaces,
  type AdvertChoice, type AdvertSpace, type AdvertTheme, type Size,
} from "@/lib/business/advert-maker";
import { has } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { withBase } from "@/lib/routes";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

type Space = AdvertSpace & Named & { free: number | null };

/** The spaces a plan includes, with the real room left in each. Null while loading, empty when they can't be read. */
export function useAdvertSpaces(enabled: boolean): Space[] | null {
  const supabase = getSupabase();
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  useEffect(() => {
    if (!supabase || !enabled) return;
    void Promise.all([
      supabase.from("placements").select("code, name_en, name_cy, width, height, mobile_width, mobile_height, premium").eq("active", true).order("code"),
      supabase.rpc("ad_spaces"),
    ]).then(([list, room]) => {
      const free = new Map(((room.data ?? []) as { code: string; free: number }[]).map((r) => [r.code, r.free]));
      setSpaces(standardSpaces((list.data ?? []) as (AdvertSpace & Named)[]).map((s) => ({ ...s, free: free.get(s.code) ?? null })));
    });
  }, [supabase, enabled]);
  return spaces;
}

const safeLink = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]+)?(\/[^\s"<>]*)?$/;

/** An advert leads to the business's own website, or to its page here when it has none. */
export function advertLink(locale: Locale, business: { slug: string; website: string | null }): string {
  return business.website && safeLink.test(business.website)
    ? business.website
    : `${window.location.origin}${withBase(businessHref(locale, business.slug))}`;
}

/** The choices for an advert, with a live picture of it at each size it will appear. */
export function AdvertFields({ t, locale, name, website, spaces, value, onChange }: {
  t: Dictionary; locale: Locale; name: string; website: string | null; spaces: Space[]; value: AdvertChoice; onChange: (v: AdvertChoice) => void;
}) {
  const a = t.adverts;
  const [photoError, setPhotoError] = useState(false);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);

  async function choosePhoto(file: File) {
    const opened = await openPhoto(file);
    setPhotoError(!opened);
    if (!opened) return;
    setPhoto(opened);
    onChange({ ...value, photo: file });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <label className={fieldLabel}>
          {a.headline}
          <input value={value.headline} maxLength={maxHeadline} onChange={(e) => onChange({ ...value, headline: e.target.value })} className={inputClass} aria-describedby="advert-headline-hint" />
          <span id="advert-headline-hint" className="mt-0.5 block text-xs font-normal text-slate-600">{format(a.headlineHint, { count: maxHeadline })}</span>
        </label>
        <fieldset>
          <legend className={fieldLabel}>{a.colour}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(Object.keys(advertThemes) as AdvertTheme[]).map((key) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 rounded-full bg-white px-3 py-1.5 text-sm ring-1 ring-slate-300 has-[:checked]:ring-2 has-[:checked]:ring-teal-600">
                <input type="radio" name="advert-colour" checked={value.theme === key} onChange={() => onChange({ ...value, theme: key })} />
                <span aria-hidden="true" className="h-4 w-4 rounded-full ring-1 ring-slate-300" style={{ background: advertThemes[key].background }} />
                {a.colours[key]}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className={fieldLabel}>
            {a.photo}
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="advert-photo-hint" className="mt-1 block w-full text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void choosePhoto(file);
              }} />
          </label>
          <p id="advert-photo-hint" className="mt-0.5 text-xs text-slate-600">{a.photoHint}</p>
          {photoError && <p role="alert" className="mt-1 text-sm text-alert-700">{a.errors.photo}</p>}
          {photo && (
            <button type="button" className={`${buttonSecondary} mt-2`} onClick={() => {
              setPhoto(null);
              onChange({ ...value, photo: null });
            }}>{a.photoRemove}</button>
          )}
        </div>
        <label className={fieldLabel}>
          {a.space}
          <select value={value.space} onChange={(e) => onChange({ ...value, space: e.target.value })} className={inputClass}>
            <option value="">{a.anySpace}</option>
            {byName(spaces, locale).map((s) => (
              <option key={s.code} value={s.code}>
                {s.free === null ? localName(s, locale) : format(s.free > 0 ? a.spaceFree : a.spaceFull, { name: localName(s, locale), count: s.free })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div>
        <p className={fieldLabel}>{a.preview}</p>
        <div className="mt-2 space-y-3">
          {advertSizes(spaces, value.space).map((size) => (
            <Preview key={`${size.width}x${size.height}`} size={size} name={name.trim() || a.previewName} headline={value.headline.trim() || a.headline}
              theme={value.theme} photo={photo} />
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-700">{website && safeLink.test(website.trim()) ? a.linkSite : a.linkPage}</p>
        <p className="mt-2 text-sm text-slate-700">{a.steps}</p>
      </div>
    </div>
  );
}

function Preview({ size, name, headline, theme, photo }: { size: Size; name: string; headline: string; theme: AdvertTheme; photo: ImageBitmap | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    void advertFont().then((font) => {
      if (active && canvas.current) drawAdvert(canvas.current, size, { name, headline }, theme, photo, font);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a size is its width and height
  }, [size.width, size.height, name, headline, theme, photo]);
  return <canvas ref={canvas} role="img" aria-label={`${headline} – ${name}`} data-advert-preview className="block h-auto max-w-full rounded ring-1 ring-slate-200" style={{ width: size.width }} />;
}

/** Makes an advert for a business that already exists. */
export function AdvertMaker({ ctx, spaces, onSent }: { ctx: OrgContext; spaces: Space[]; onSent: () => Promise<void> }) {
  const supabase = getSupabase()!;
  const [choice, setChoice] = useState<AdvertChoice>(emptyAdvert);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = ctx.t.adverts;
  if (spaces.length === 0) return null;

  return (
    <form
      data-advert-maker
      className="space-y-4 rounded-xl bg-white p-5 shadow-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (choice.headline.trim().length < 3) return setError(format(a.errors.headline, { count: maxHeadline }));
        setBusy(true);
        const { error: err } = await sendAdvert(supabase, AD_CREATIVES_BUCKET,
          { id: ctx.org.id, name: ctx.org.name, link: advertLink(ctx.locale, ctx.org) }, choice, spaces);
        setBusy(false);
        if (err) return setError(errorText(err));
        await onSent();
      }}
    >
      <h3 className="text-xl font-bold text-sea-900">{a.title}</h3>
      {!has(ctx.ent, "banner_placements") && (
        <Notice tone="info">{a.signUpHint} <Link href={manageHref(ctx.locale, ctx.org.id, "plan")} className="font-semibold underline">{a.seePlans}</Link></Notice>
      )}
      <AdvertFields t={ctx.t} locale={ctx.locale} name={ctx.org.name} website={ctx.org.website} spaces={spaces} value={choice} onChange={setChoice} />
      {error && <p role="alert" className="rounded-md bg-alert-100 p-3 text-sm text-alert-700">{error}</p>}
      <button type="submit" className={buttonPrimary} disabled={busy}>{busy ? a.sending : a.send}</button>
    </form>
  );
}
