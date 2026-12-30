"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { AdvertFields, advertLink, useAdvertSpaces } from "@/components/business/advert-maker";
import type { OrgContext } from "@/components/business/dashboard";
import {
  AD_CREATIVES_BUCKET, BUSINESS_IMAGES_BUCKET, businessImageUrl, CategorySelect, loadBusinessOptions, manageHref, type CategoryOption, type Option,
} from "@/components/business/shared";
import { CardInterestSignUp, setCardInterest } from "@/components/pass/business-interest";
import { fieldLabel, localName } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import {
  businessActions, businessInputSchema, has, type DirectoryStatus, type Feature,
} from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { imageExtension, imageProblem } from "@/lib/marketplace/model";
import { emptyAdvert, maxHeadline, sendAdvert, type AdvertChoice } from "@/lib/business/advert-maker";
import { cleanImage } from "@/lib/images";
import { socialLabels, socialNetworks, type SocialNetwork } from "@/lib/social";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

export const orgColumns =
  "id, name, slug, category_id, locality_id, summary, description, address_text, telephone, email, website, " +
  "is_mainland, serves_whole_island, service_locality_ids, social_links, logo_path, cover_path, directory_status, moderation_note, origin, " +
  "page_layout, page_facts, registrations, " +
  "category:categories(slug, name_en, name_cy, page_layout)";

export interface OrgRow {
  id: string;
  name: string;
  slug: string;
  category_id: string | null;
  locality_id: string | null;
  summary: string | null;
  description: string | null;
  address_text: string | null;
  telephone: string | null;
  email: string | null;
  website: string | null;
  is_mainland: boolean;
  serves_whole_island: boolean;
  service_locality_ids: string[];
  social_links: Record<string, string>;
  logo_path: string | null;
  cover_path: string | null;
  directory_status: DirectoryStatus;
  moderation_note: string | null;
  origin: "genuine" | "demo";
  /** The owner's own page type; null follows the category. Counts only while the plan has `tailored_page`. */
  page_layout: string | null;
  page_facts: string[];
  registrations: string | null;
  /** Decides the page layout and the names used for items (menu, products, services…). */
  category: { slug: string; name_en: string; name_cy: string; page_layout: string } | null;
}

interface Form {
  name: string;
  category_id: string;
  locality_id: string;
  summary: string;
  description: string;
  address_text: string;
  telephone: string;
  email: string;
  website: string;
  is_mainland: boolean;
  serves_whole_island: boolean;
  service_locality_ids: string[];
  social_links: Record<SocialNetwork, string>;
}

/** What a new business starts with when we already list it. */
export type ListedDetails = Pick<OrgRow, "name" | "category_id" | "locality_id" | "address_text" | "website">;

function formFrom(org?: Partial<OrgRow>): Form {
  const social = Object.fromEntries(socialNetworks.map((n) => [n, org?.social_links?.[n] ?? ""])) as Record<SocialNetwork, string>;
  return {
    name: org?.name ?? "",
    category_id: org?.category_id ?? "",
    locality_id: org?.locality_id ?? "",
    summary: org?.summary ?? "",
    description: org?.description ?? "",
    address_text: org?.address_text ?? "",
    telephone: org?.telephone ?? "",
    email: org?.email ?? "",
    website: org?.website ?? "",
    is_mainland: org?.is_mainland ?? false,
    serves_whole_island: org?.serves_whole_island ?? true,
    service_locality_ids: org?.service_locality_ids ?? [],
    social_links: social,
  };
}

/** Creates a business (no ctx) or edits one. Paid fields show only when the plan includes them. */
export function BusinessEditor({ locale, t, ctx, listed }: { locale: Locale; t: Dictionary; ctx?: OrgContext; listed?: ListedDetails }) {
  const supabase = getSupabase()!;
  const router = useRouter();
  const [form, setForm] = useState<Form>(() => formFrom(ctx?.org ?? listed));
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [localities, setLocalities] = useState<Option[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // A new business can choose its advert here. It's made once the business exists.
  const [wantsAdvert, setWantsAdvert] = useState(false);
  const [advert, setAdvert] = useState<AdvertChoice>(emptyAdvert);
  const [cardInterest, setCardInterestChoice] = useState({ interested: false, idea: "" });
  const spaces = useAdvertSpaces(!ctx);
  const e = t.business.editor;
  const ent = ctx?.ent ?? {};
  const canManage = !ctx || ctx.role !== "editor";
  const suspended = ctx?.org.directory_status === "suspended";

  useEffect(() => {
    void loadBusinessOptions(supabase).then((o) => {
      setCategories(o.categories);
      setLocalities(o.localities);
    });
  }, [supabase]);

  useEffect(() => setForm(formFrom(ctx?.org ?? listed)), [ctx?.org, listed]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    setStatus(null);
    const parsed = businessInputSchema.safeParse(form);
    if (!parsed.success) {
      const fields = new Set(parsed.error.issues.map((i) => String(i.path[0])));
      const keyed: [string, string][] = [
        ["name", e.errors.name], ["category_id", e.errors.category], ["locality_id", e.errors.locality],
        ["summary", e.errors.summary], ["website", e.errors.website], ["email", e.errors.email],
        ["telephone", e.errors.telephone], ["social_links", e.errors.social],
      ];
      return setErrors(keyed.filter(([k]) => fields.has(k)).map(([, msg]) => msg));
    }
    if (!ctx && wantsAdvert && advert.headline.trim().length < 3) {
      return setErrors([format(t.adverts.errors.headline, { count: maxHeadline })]);
    }
    setErrors([]);
    const v = parsed.data;
    // Only send paid fields the plan includes, so a lapsed plan never blocks saving the rest.
    const row: Record<string, unknown> = {
      name: v.name, category_id: v.category_id, locality_id: v.locality_id, summary: v.summary,
      address_text: v.address_text, telephone: v.telephone, email: v.email, website: v.website,
      is_mainland: v.is_mainland, serves_whole_island: v.serves_whole_island,
      service_locality_ids: v.serves_whole_island ? [] : v.service_locality_ids,
    };
    if (has(ent, "enhanced_description")) row.description = v.description;
    if (has(ent, "social_links")) row.social_links = v.social_links;
    setBusy(true);
    if (!ctx) {
      const { data: auth } = await supabase.auth.getUser();
      const { data, error } = await supabase.from("organisations").insert({ ...row, created_by: auth.user?.id }).select("id, slug").single();
      if (error || !data) {
        setBusy(false);
        return setStatus({ ok: false, text: errorText(error) });
      }
      let made = "";
      if (wantsAdvert) {
        const sent = await sendAdvert(supabase, AD_CREATIVES_BUCKET,
          { id: data.id, name: v.name, link: advertLink(locale, { slug: data.slug, website: v.website }) }, advert, spaces ?? []);
        made = sent.error ? "&advert=failed" : "&advert=saved";
      }
      if (cardInterest.interested && await setCardInterest(supabase, data.id, true, cardInterest.idea)) made += "&card=failed";
      setBusy(false);
      router.replace(`${manageHref(locale, data.id)}&created=1${made}`);
      return;
    }
    const { error } = await supabase.from("organisations").update(row).eq("id", ctx.org.id);
    setBusy(false);
    if (error) return setStatus({ ok: false, text: errorText(error) });
    setStatus({ ok: true, text: e.saved });
    await ctx.reload();
  }

  async function submit() {
    if (!ctx) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("business_submit", { p_org: ctx.org.id });
    setBusy(false);
    if (error) return setStatus({ ok: false, text: errorText(error) });
    setStatus({ ok: true, text: data === "published" ? e.submittedPublished : e.submittedPending });
    await ctx.reload();
  }

  async function withdraw() {
    if (!ctx) return;
    const { error } = await supabase.from("organisations").update({ directory_status: "draft" }).eq("id", ctx.org.id);
    if (error) return setStatus({ ok: false, text: errorText(error) });
    await ctx.reload();
  }

  const locked = (feature: Feature) => (
    <p className="mt-1 text-xs text-slate-500">{format(e.locked, { plan: ctx?.planFor(feature) ?? "" })}</p>
  );
  const query = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const created = query.get("created") === "1";

  return (
    <form
      className="space-y-5 rounded-xl bg-white p-5 shadow-sm"
      onSubmit={(ev) => {
        ev.preventDefault();
        void save();
      }}
    >
      {!ctx && <h2 className="text-xl font-bold text-sea-900">{t.business.dashboard.createTitle}</h2>}
      {listed && <Notice tone="info">{t.listings.join.filled}</Notice>}
      {created && ctx?.org.directory_status === "draft" && <Notice tone="info">{e.created}</Notice>}
      {ctx && query.get("advert") === "saved" && ctx.org.directory_status === "draft" && (
        <Notice tone="info">
          {t.adverts.savedNoBusiness}{" "}
          {!has(ent, "banner_placements") && <Link href={manageHref(locale, ctx.org.id, "plan")} className="font-semibold underline">{t.adverts.seePlans}</Link>}
        </Notice>
      )}
      {ctx && query.get("advert") === "failed" && <Notice tone="error">{t.adverts.signUpFailed}</Notice>}
      {suspended && <Notice tone="error">{e.suspended}</Notice>}
      <fieldset disabled={suspended || !canManage} className="space-y-4">
        <label className={fieldLabel}>
          {e.name}
          <input value={form.name} onChange={(ev) => set("name", ev.target.value)} maxLength={120} required className={inputClass} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={fieldLabel}>
            {e.category}
            <CategorySelect t={t} locale={locale} categories={categories} value={form.category_id} emptyLabel={t.business.directory.any}
              onChange={(v) => set("category_id", v)} />
          </label>
          <label className={fieldLabel}>
            {e.locality}
            <select value={form.locality_id} onChange={(ev) => set("locality_id", ev.target.value)} className={inputClass}>
              <option value="">{t.business.directory.any}</option>
              {byName(localities, locale).map((l) => <option key={l.id} value={l.id}>{localName(l, locale)}</option>)}
            </select>
          </label>
        </div>
        <label className={fieldLabel}>
          {e.summary}
          <textarea value={form.summary} onChange={(ev) => set("summary", ev.target.value)} maxLength={300} rows={2} className={inputClass} aria-describedby="summary-hint" />
          <span id="summary-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{e.summaryHint} ({form.summary.length}/300)</span>
        </label>
        <div>
          <label className={fieldLabel}>
            {e.description}
            <textarea value={form.description} onChange={(ev) => set("description", ev.target.value)} maxLength={3000} rows={6}
              disabled={!has(ent, "enhanced_description")} className={`${inputClass} disabled:bg-slate-50`} />
          </label>
          {!has(ent, "enhanced_description") && locked("enhanced_description")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={fieldLabel}>
            {e.telephone}
            <input value={form.telephone} onChange={(ev) => set("telephone", ev.target.value)} maxLength={40} inputMode="tel" className={inputClass} />
          </label>
          <label className={fieldLabel}>
            {e.email}
            <input type="email" value={form.email} onChange={(ev) => set("email", ev.target.value)} maxLength={200} className={inputClass} />
          </label>
          <label className={fieldLabel}>
            {e.website}
            <input type="url" value={form.website} placeholder="https://" onChange={(ev) => set("website", ev.target.value)} maxLength={500} className={inputClass} aria-describedby="website-hint" />
            <span id="website-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{e.websiteHint}</span>
          </label>
          <label className={fieldLabel}>
            {e.address}
            <textarea value={form.address_text} onChange={(ev) => set("address_text", ev.target.value)} maxLength={300} rows={2} className={inputClass} aria-describedby="address-hint" />
            <span id="address-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{e.addressHint}</span>
          </label>
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_mainland} onChange={(ev) => set("is_mainland", ev.target.checked)} />
            {e.mainland}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.serves_whole_island} onChange={(ev) => set("serves_whole_island", ev.target.checked)} />
            {e.wholeIsland}
          </label>
        </div>
        {!form.serves_whole_island && (
          <fieldset>
            <legend className={fieldLabel}>{e.serviceAreas}</legend>
            <div className="mt-2 grid max-h-56 grid-cols-2 gap-1 overflow-y-auto rounded-md border border-slate-200 p-2 sm:grid-cols-3">
              {localities.map((l) => (
                <label key={l.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.service_locality_ids.includes(l.id)}
                    onChange={(ev) =>
                      set("service_locality_ids", ev.target.checked
                        ? [...form.service_locality_ids, l.id]
                        : form.service_locality_ids.filter((x) => x !== l.id))
                    }
                  />
                  {localName(l, locale)}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend className={fieldLabel}>{e.social}</legend>
          {!has(ent, "social_links") && locked("social_links")}
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {socialNetworks.map((n) => (
              <label key={n} className="text-sm">
                {socialLabels[n]}
                <input type="url" value={form.social_links[n]} placeholder="https://" disabled={!has(ent, "social_links")}
                  onChange={(ev) => set("social_links", { ...form.social_links, [n]: ev.target.value })} maxLength={500}
                  className={`${inputClass} disabled:bg-slate-50`} />
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      {!ctx && spaces && spaces.length > 0 && (
        <fieldset className="space-y-4 rounded-xl bg-sand-100 p-4" data-sign-up-advert>
          <legend className="float-left mb-2 w-full text-lg font-bold text-sea-900">{t.adverts.signUpTitle}</legend>
          <label className="clear-both flex items-start gap-2 font-medium text-slate-800">
            <input type="checkbox" className="mt-1" checked={wantsAdvert} onChange={(ev) => setWantsAdvert(ev.target.checked)} aria-describedby="advert-ask-hint" />
            {t.adverts.signUpAsk}
          </label>
          <p id="advert-ask-hint" className="text-sm text-slate-700">{t.adverts.signUpHint}</p>
          {wantsAdvert && <AdvertFields t={t} locale={locale} name={form.name} website={form.website} spaces={spaces} value={advert} onChange={setAdvert} />}
        </fieldset>
      )}

      {!ctx && <CardInterestSignUp t={t} value={cardInterest} onChange={setCardInterestChoice} />}

      {errors.length > 0 && (
        <ul role="alert" className="list-disc rounded-md bg-alert-100 p-3 pl-8 text-sm text-alert-700">
          {errors.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
      {!suspended && canManage && (
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonPrimary} disabled={busy}>{ctx ? e.save : t.business.dashboard.create}</button>
          {ctx && businessActions(ctx.org.directory_status).includes("submit") && (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void submit()}>{e.submit}</button>
          )}
          {ctx && businessActions(ctx.org.directory_status).includes("withdraw") && (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void withdraw()}>{e.withdraw}</button>
          )}
        </div>
      )}
      {status && <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}

      {ctx && !suspended && canManage && (
        <div className="grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
          <ImageField ctx={ctx} field="logo_path" feature="logo" label={e.logo} />
          <ImageField ctx={ctx} field="cover_path" feature="cover" label={e.cover} />
        </div>
      )}
    </form>
  );
}

function ImageField({ ctx, field, feature, label }: { ctx: OrgContext; field: "logo_path" | "cover_path"; feature: Feature; label: string }) {
  const supabase = getSupabase()!;
  const [error, setError] = useState<string | null>(null);
  const e = ctx.t.business.editor;
  const path = ctx.org[field];
  const allowed = has(ctx.ent, feature);

  async function upload(original: File) {
    setError(null);
    if (imageProblem({ type: original.type, size: 0 })) return setError(e.errors.uploadType);
    const file = await cleanImage(original);
    const problem = file ? imageProblem(file) : "type";
    if (!file || problem) return setError(problem === "size" ? e.errors.uploadSize : e.errors.uploadType);
    const next = `${ctx.org.id}/${field.replace("_path", "")}-${crypto.randomUUID()}.${imageExtension(file.type)}`;
    const stored = await supabase.storage.from(BUSINESS_IMAGES_BUCKET).upload(next, file, { contentType: file.type, upsert: false });
    if (stored.error) return setError(e.errors.uploadFailed);
    const { error: rowError } = await supabase.from("organisations").update({ [field]: next }).eq("id", ctx.org.id);
    if (rowError) {
      await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([next]);
      return setError(errorText(rowError));
    }
    if (path) await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([path]);
    await ctx.reload();
  }

  async function remove() {
    const { error: rowError } = await supabase.from("organisations").update({ [field]: null }).eq("id", ctx.org.id);
    if (rowError) return setError(errorText(rowError));
    if (path) await supabase.storage.from(BUSINESS_IMAGES_BUCKET).remove([path]);
    await ctx.reload();
  }

  return (
    <div>
      <p className={fieldLabel}>{label}</p>
      {path && (
        // eslint-disable-next-line @next/next/no-img-element -- business image from storage
        <img src={businessImageUrl(supabase, path)} alt="" className={`mt-2 rounded object-cover ${field === "logo_path" ? "h-20 w-20" : "aspect-[3/1] w-full"}`} />
      )}
      {allowed ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className={`${buttonSecondary} cursor-pointer`}>
            {e.upload}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                ev.target.value = "";
                if (file) void upload(file);
              }} />
          </label>
          {path && <button type="button" className={buttonSecondary} onClick={() => void remove()}>{e.remove}</button>}
        </div>
      ) : (
        <p className="mt-1 text-xs text-slate-500">{format(e.locked, { plan: ctx.planFor(feature) })}</p>
      )}
      {error && <p role="alert" className="mt-1 text-sm text-alert-700">{error}</p>}
    </div>
  );
}
