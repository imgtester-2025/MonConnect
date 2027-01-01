"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { ListingCode } from "@/components/marketplace/listing-code";
import { MarketClosed } from "@/components/marketplace/market-open";
import { useSiteState } from "@/components/site-state";
import { CheckResult } from "@/components/marketplace/check-result";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import {
  fieldLabel, imageUrl, LISTING_IMAGES_BUCKET, listingHref, localName, StatusBadge, useMemberId, type Named,
} from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import {
  conditions, imageExtension, imageProblem, kindFromParam, listingKinds, LISTING_CODE_NEEDED, listingInputSchema, parsePounds, penceToInput,
  type Condition, type ListingKind, type ListingStatus, type PriceType,
} from "@/lib/marketplace/model";
import { href } from "@/lib/routes";
import { cleanImage } from "@/lib/images";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

interface Option extends Named {
  id: string;
}

interface FormState {
  kind: ListingKind;
  categoryId: string;
  title: string;
  description: string;
  condition: Condition;
  price: string;
  priceType: PriceType;
  localityId: string;
  collectionAvailable: boolean;
  deliveryAvailable: boolean;
  businessSeller: boolean;
}

interface Stored {
  id: string;
  status: ListingStatus;
  moderation_note: string | null;
}

interface Photo {
  id: string;
  storage_path: string;
  position: number;
  alt_text: string | null;
}

type ErrorKey = keyof Dictionary["market"]["editor"]["errors"];

const emptyForm = (kind: ListingKind): FormState => ({
  kind, categoryId: "", title: "", description: "", condition: "good", price: "", priceType: "fixed",
  localityId: "", collectionAvailable: true, deliveryAvailable: false, businessSeller: false,
});

export function ListingEditor({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const params = useSearchParams();
  const uid = useMemberId(supabase);
  const e = t.market.editor;
  const [listingId, setListingId] = useState(params.get("id"));
  const [form, setForm] = useState<FormState>(emptyForm(kindFromParam(params.get("kind")) ?? "freebay"));
  const [stored, setStored] = useState<Stored | null>(null);
  const [categories, setCategories] = useState<Option[]>([]);
  const [localities, setLocalities] = useState<Option[]>([]);
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, true>>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Asking for the emailed code. My listings opens this page with it showing. */
  const [codeOpen, setCodeOpen] = useState(params.get("code") === "1");
  /** Goes up with each save, so that the moderation result is read again. */
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState(!params.get("id"));
  const { markets } = useSiteState();
  const openKinds = listingKinds.filter((k) => markets[k]);
  /** A new listing asked for in a closed section moves to the one that is open. */
  const moveTo = !listingId && !markets[form.kind] ? openKinds[0] : undefined;

  useEffect(() => {
    if (moveTo) setForm((f) => ({ ...f, kind: moveTo, categoryId: "" }));
  }, [moveTo]);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("locations").select("id, name_en, name_cy").in("kind", ["town", "village"]).eq("on_anglesey", true).order("name_en")
      .then(({ data }) => setLocalities((data ?? []) as Option[]));
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("categories").select("id, name_en, name_cy").eq("module", form.kind).eq("prohibited", false).eq("active", true).order("sort_order")
      .then(({ data }) => setCategories((data ?? []) as Option[]));
  }, [supabase, form.kind]);

  useEffect(() => {
    if (!supabase || !listingId || !uid) return;
    supabase
      .from("marketplace_listings")
      .select("id, kind, category_id, title, description, condition, price_pence, price_type, locality_id, collection_available, delivery_available, business_seller, status, moderation_note, seller_id")
      .eq("id", listingId)
      .maybeSingle()
      .then(({ data }) => {
        setLoaded(true);
        if (!data || data.seller_id !== uid) return setStored(null);
        setStored({ id: data.id, status: data.status, moderation_note: data.moderation_note });
        setForm({
          kind: data.kind, categoryId: data.category_id, title: data.title, description: data.description,
          condition: data.condition, price: penceToInput(data.price_pence), priceType: data.price_type ?? "fixed",
          localityId: data.locality_id, collectionAvailable: data.collection_available, deliveryAvailable: data.delivery_available,
          businessSeller: data.business_seller,
        });
      });
  }, [supabase, listingId, uid]);

  if (!supabase) return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (uid === null) {
    return (
      <p className="mt-4">
        <Link href={href(locale, "account/sign-in")} className="font-semibold text-teal-700 underline">{t.nav.signIn}</Link>
        {" · "}{e.signInRequired}
      </p>
    );
  }
  if (uid === undefined || !loaded) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;
  if (listingId && !stored) return <Notice tone="error">{t.market.detail.notFound}</Notice>;

  if (!stored && !openKinds.length) return <MarketClosed kind={form.kind} locale={locale} t={t} />;

  const editable = !stored || ["draft", "awaiting_approval", "published", "reserved", "expired"].includes(stored.status);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  function validate() {
    const pricePence = form.kind === "for_sale" ? parsePounds(form.price) : null;
    const parsed = listingInputSchema.safeParse({
      kind: form.kind, categoryId: form.categoryId, title: form.title, description: form.description,
      condition: form.condition, pricePence, priceType: form.kind === "for_sale" ? form.priceType : null,
      localityId: form.localityId, collectionAvailable: form.collectionAvailable, deliveryAvailable: form.deliveryAvailable,
      businessSeller: form.kind === "for_sale" && form.businessSeller,
    });
    if (parsed.success) {
      setErrors({});
      return parsed.data;
    }
    const next: Partial<Record<ErrorKey, true>> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]) as ErrorKey;
      if (key in e.errors) next[key] = true;
    }
    setErrors(next);
    return null;
  }

  async function save(): Promise<string | null> {
    const input = validate();
    if (!input || !supabase) return null;
    const row = {
      category_id: input.categoryId, title: input.title, description: input.description, condition: input.condition,
      price_pence: input.pricePence, price_type: input.priceType, locality_id: input.localityId,
      collection_available: input.collectionAvailable, delivery_available: input.deliveryAvailable,
      business_seller: input.businessSeller,
    };
    setBusy(true);
    const result = stored
      ? await supabase.from("marketplace_listings").update(row).eq("id", stored.id).select("id, status, moderation_note").single()
      : await supabase.from("marketplace_listings").insert({ ...row, kind: input.kind }).select("id, status, moderation_note").single();
    setBusy(false);
    if (result.error) {
      setMessage({ ok: false, text: result.error.message });
      return null;
    }
    const saved = result.data as Stored;
    setStored(saved);
    if (!listingId) {
      setListingId(saved.id);
      router.replace(`${href(locale, "account/listings/edit")}?id=${saved.id}`, { scroll: false });
    }
    setRound((n) => n + 1);
    setMessage({ ok: true, text: e.saved });
    return saved.id;
  }

  async function publish() {
    const id = await save();
    if (id) await submitListing(id);
  }

  async function submitListing(id: string) {
    if (!supabase) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("marketplace_submit_listing", { p_listing: id });
    setBusy(false);
    if (error?.code === LISTING_CODE_NEEDED) {
      setMessage(null);
      return setCodeOpen(true);
    }
    if (error) return setMessage({ ok: false, text: error.message });
    setCodeOpen(false);
    setStored((s) => (s ? { ...s, status: data as ListingStatus } : s));
    setRound((n) => n + 1);
    setMessage(data === "published" ? { ok: true, text: e.published } : null);
  }

  const err = (key: ErrorKey) => (errors[key] ? <span className="mt-1 block text-sm text-alert-700">{e.errors[key]}</span> : null);

  return (
    <div className="mt-4 space-y-6">
      {stored && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <StatusBadge t={t} status={stored.status} />
          {["published", "reserved"].includes(stored.status) && (
            <Link href={listingHref(locale, stored.id)} className="font-semibold text-teal-700 underline">{t.market.mine.actions.view}</Link>
          )}
          <Link href={href(locale, "account/listings")} className="font-semibold text-teal-700 underline">{t.market.mine.title}</Link>
        </div>
      )}
      {stored && !markets[form.kind] && <Notice tone="info">{format(t.market.closed.yours, { section: t.market.kinds[form.kind] })}</Notice>}
      {stored?.moderation_note && (
        <Notice tone="info">{format(e.moderatorNote, { note: stored.moderation_note })}</Notice>
      )}
      {stored && ["published", "reserved"].includes(stored.status) && <p className="text-sm text-slate-600">{e.liveEditNote}</p>}

      <form
        noValidate
        className="space-y-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={!editable || busy} className="space-y-4">
          {!stored && (
            <fieldset>
              <legend className={fieldLabel}>{e.chooseKind}</legend>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {openKinds.map((k) => (
                  <label key={k} className={`cursor-pointer rounded-md border p-3 ${form.kind === k ? "border-teal-600 bg-teal-50" : "border-slate-300"}`}>
                    <input type="radio" name="kind" value={k} checked={form.kind === k} className="mr-2"
                      onChange={() => setForm((f) => ({ ...f, kind: k, categoryId: "" }))} />
                    <span className="font-semibold">{t.market.kinds[k]}</span>
                    <span className="block text-sm text-slate-600">{k === "freebay" ? e.freebayHint : e.forSaleHint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className={fieldLabel}>
            {e.category}
            <select value={form.categoryId} onChange={(ev) => set("categoryId", ev.target.value)} className={inputClass} aria-invalid={!!errors.categoryId}>
              <option value="">{e.chooseCategory}</option>
              {byName(categories, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
            </select>
            {err("categoryId")}
          </label>
          <label className={fieldLabel}>
            {e.title}
            <input value={form.title} maxLength={100} onChange={(ev) => set("title", ev.target.value)} className={inputClass}
              aria-invalid={!!errors.title} aria-describedby="title-hint" />
            <span id="title-hint" className="mt-1 block text-xs font-normal text-slate-500">{e.titleHint}</span>
            {err("title")}
          </label>
          <label className={fieldLabel}>
            {e.description}
            <textarea value={form.description} maxLength={4000} rows={6} onChange={(ev) => set("description", ev.target.value)}
              className={inputClass} aria-invalid={!!errors.description} aria-describedby="description-hint" />
            <span id="description-hint" className="mt-1 block text-xs font-normal text-slate-500">{e.descriptionHint}</span>
            {err("description")}
          </label>
          <label className={fieldLabel}>
            {e.condition}
            <select value={form.condition} onChange={(ev) => set("condition", ev.target.value as Condition)} className={inputClass}>
              {conditions.map((c) => <option key={c} value={c}>{t.market.conditions[c]}</option>)}
            </select>
          </label>
          {form.kind === "for_sale" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={fieldLabel}>
                {e.price}
                <input inputMode="decimal" value={form.price} onChange={(ev) => set("price", ev.target.value)} className={inputClass}
                  aria-invalid={!!errors.pricePence} />
                {err("pricePence")}
              </label>
              <label className={fieldLabel}>
                {e.priceType}
                <select value={form.priceType} onChange={(ev) => set("priceType", ev.target.value as PriceType)} className={inputClass}>
                  <option value="fixed">{e.fixed}</option>
                  <option value="offers">{e.offers}</option>
                </select>
              </label>
            </div>
          )}
          <label className={fieldLabel}>
            {e.locality}
            <select value={form.localityId} onChange={(ev) => set("localityId", ev.target.value)} className={inputClass}
              aria-invalid={!!errors.localityId} aria-describedby="locality-hint">
              <option value="">—</option>
              {byName(localities, locale).map((l) => <option key={l.id} value={l.id}>{localName(l, locale)}</option>)}
            </select>
            <span id="locality-hint" className="mt-1 block text-xs font-normal text-slate-500">{e.localityHint}</span>
            {err("localityId")}
          </label>
          <div className="space-y-1">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.collectionAvailable} onChange={(ev) => set("collectionAvailable", ev.target.checked)} />
              {e.collection}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.deliveryAvailable} onChange={(ev) => set("deliveryAvailable", ev.target.checked)} />
              {e.delivery}
            </label>
            {err("collectionAvailable")}
          </div>
          {form.kind === "for_sale" && (
            <div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.businessSeller} aria-describedby="business-hint" onChange={(ev) => set("businessSeller", ev.target.checked)} />
                {e.business}
              </label>
              <p id="business-hint" className="mt-1 text-xs text-slate-500">{e.businessHint}</p>
            </div>
          )}
          {(!stored || stored.status === "draft") && <p className="text-sm text-slate-600">{e.sellerNote}</p>}
          <div className="flex flex-wrap gap-2">
            {(!stored || stored.status === "draft") && (
              <>
                <button type="submit" className={buttonSecondary}>{e.saveDraft}</button>
                {markets[form.kind] && <button type="button" className={buttonPrimary} onClick={() => void publish()}>{e.submit}</button>}
              </>
            )}
            {stored && stored.status !== "draft" && editable && (
              <button type="submit" className={buttonPrimary}>{e.saveChanges}</button>
            )}
          </div>
        </fieldset>
      </form>
      {codeOpen && stored?.status === "draft" && <ListingCode key={stored.id} listingId={stored.id} t={t} onDone={() => submitListing(stored.id)} />}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`rounded-md p-3 text-sm ${message.ok ? "bg-teal-100 text-teal-800" : "bg-alert-100 text-alert-700"}`}>
          {message.text}
        </p>
      )}
      {stored && (
        <CheckResult key={round} listingId={stored.id} status={stored.status} locale={locale} t={t}
          onStatus={(status) => setStored((s) => (s ? { ...s, status: status as ListingStatus } : s))} />
      )}

      <section aria-labelledby="photos-heading" className="border-t border-slate-200 pt-4">
        <h2 id="photos-heading" className="text-lg font-bold text-sea-900">{e.photos}</h2>
        {stored && editable ? <Photos listingId={stored.id} uid={uid} t={t} /> : <p className="mt-1 text-sm text-slate-600">{e.photosAfterSave}</p>}
      </section>
    </div>
  );
}

function Photos({ listingId, uid, t }: { listingId: string; uid: string; t: Dictionary }) {
  const supabase = getSupabase()!;
  const e = t.market.editor;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [max, setMax] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("listing_images").select("id, storage_path, position, alt_text").eq("listing_id", listingId).order("position");
    setPhotos((data ?? []) as Photo[]);
  }, [supabase, listingId]);

  useEffect(() => {
    void load();
    supabase.from("site_settings").select("value").eq("key", "marketplace.max_images").maybeSingle()
      .then(({ data }) => typeof data?.value === "number" && setMax(data.value));
  }, [supabase, load]);

  async function upload(original: File) {
    setError(null);
    if (imageProblem({ type: original.type, size: 0 })) return setError(e.uploadType);
    setBusy(true);
    const file = await cleanImage(original);
    const problem = file ? imageProblem(file) : "type";
    if (!file || problem) {
      setBusy(false);
      return setError(problem === "size" ? e.uploadSize : e.uploadType);
    }
    const position = Array.from({ length: 20 }, (_, i) => i).find((p) => !photos.some((ph) => ph.position === p)) ?? 0;
    const path = `${uid}/${listingId}-${crypto.randomUUID()}.${imageExtension(file.type)}`;
    const stored = await supabase.storage.from(LISTING_IMAGES_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (stored.error) {
      setBusy(false);
      return setError(e.uploadFailed);
    }
    const { error: rowError } = await supabase.from("listing_images").insert({ listing_id: listingId, storage_path: path, position });
    if (rowError) {
      await supabase.storage.from(LISTING_IMAGES_BUCKET).remove([path]);
      setError(rowError.message);
    }
    setBusy(false);
    await load();
  }

  async function remove(photo: Photo) {
    setBusy(true);
    await supabase.from("listing_images").delete().eq("id", photo.id);
    await supabase.storage.from(LISTING_IMAGES_BUCKET).remove([photo.storage_path]);
    setBusy(false);
    await load();
  }

  return (
    <div className="mt-2 space-y-3">
      <p className="text-sm text-slate-600">{format(e.photosHint, { max })}</p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((p) => (
          <li key={p.id} className="space-y-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- member photo from storage */}
            <img src={imageUrl(supabase, p.storage_path)} alt={p.alt_text ?? ""} className="aspect-square w-full rounded object-cover" />
            <input defaultValue={p.alt_text ?? ""} maxLength={200} aria-label={e.altText} placeholder={e.altText}
              className="block w-full rounded border border-slate-300 px-2 py-1 text-xs"
              onBlur={(ev) => void supabase.from("listing_images").update({ alt_text: ev.target.value.trim() || null }).eq("id", p.id).then(() => undefined)} />
            <button type="button" className="text-sm text-alert-700 underline" disabled={busy} onClick={() => void remove(p)}>{e.removePhoto}</button>
          </li>
        ))}
      </ul>
      {photos.length < max && (
        <label className={`${buttonSecondary} inline-block cursor-pointer`}>
          {e.addPhoto}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy}
            onChange={(ev) => {
              const file = ev.target.files?.[0];
              ev.target.value = "";
              if (file) void upload(file);
            }} />
        </label>
      )}
      {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
    </div>
  );
}
