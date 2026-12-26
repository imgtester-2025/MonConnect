"use client";

import Link from "next/link";
import { useSiteState } from "@/components/site-state";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { FoundingBadge } from "@/components/business/founding";
import { businessImageUrl, manageHref } from "@/components/business/shared";
import { ClaimByInvitation, ListingSources, RemoveListing, UnclaimedBadge } from "@/components/business/unclaimed";
import { DemoBadge, fieldLabel, formatDay, localName, SignInPrompt, useMemberId, type Named } from "@/components/marketplace/shared";
import { IllustrativePhoto, PhotoCreditLine } from "@/components/content-photo";
import { errorText } from "@/lib/admin/access";
import { asLayout, groupItems, layoutConfig, type PageItem, type PageLayout } from "@/lib/business/layouts";
import type { ContentPhoto } from "@/lib/content-photos";
import { businessTheme, illustration, illustrations } from "@/lib/illustrations";
import { claimSchema, enquirySchema, socialNetworks, type DirectoryStatus } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { Reviews } from "@/components/reviews/reviews";
import { href } from "@/lib/routes";
import { signUpsOpen } from "@/lib/site-state";
import { getSupabase } from "@/lib/supabase/client";

interface PageData {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  origin: "genuine" | "demo";
  status: DirectoryStatus;
  telephone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  is_mainland: boolean;
  serves_whole_island: boolean;
  last_verified_at: string | null;
  claimed: boolean;
  imported_source: string | null;
  sample: boolean;
  preview: boolean;
  category: (Named & { slug: string; layout?: string }) | null;
  locality: (Named & { slug: string }) | null;
  service_localities: Named[];
  logo_path: string | null;
  cover_path: string | null;
  description: string | null;
  social_links: Record<string, string>;
  takes_enquiries: boolean;
  full_page: boolean;
}

interface Section {
  images: { id: string; storage_path: string; alt_text: string | null }[];
  services: PageItem[];
  offers: { id: string; title: string; details: string | null; valid_until: string | null }[];
  passOffers: { id: string; title: string; details: string | null }[];
}

/** Sample rows from the dictionaries; empty fields are left out. */
type SampleText = { name: string; description?: string; price?: string; section?: string };

const socialLabels: Record<string, string> = {
  facebook: "Facebook", instagram: "Instagram", x: "X", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube",
};

export function BusinessPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const params = useSearchParams();
  const slug = params.get("slug") ?? "";
  const previewToken = params.get("preview");
  const uid = useMemberId(supabase);
  const [page, setPage] = useState<PageData | null | undefined>(undefined);
  const { puffinCard, stage } = useSiteState();
  const [sections, setSections] = useState<Section>({ images: [], services: [], offers: [], passOffers: [] });
  const [role, setRole] = useState<string | null>(null);
  const [founding, setFounding] = useState(false);
  const p = t.business.page;

  useEffect(() => {
    if (!supabase || !slug || uid === undefined) return;
    let active = true;
    void (async () => {
      const { data } = await supabase.rpc("business_page", { p_slug: slug, p_preview: previewToken });
      if (!active) return;
      const found = (data ?? null) as PageData | null;
      setPage(found);
      if (!found) return;
      // Sections are only returned while the business's plan includes them (row-level security).
      const [images, services, offers, member, passOffers, badge] = await Promise.all([
        supabase.from("business_images").select("id, storage_path, alt_text").eq("organisation_id", found.id).order("position"),
        supabase.from("business_services").select("id, name, description, price_text, section, image_path").eq("organisation_id", found.id).order("position").order("created_at"),
        supabase.from("business_offers").select("id, title, details, valid_until").eq("organisation_id", found.id).order("created_at"),
        uid ? supabase.from("organisation_members").select("member_role").eq("organisation_id", found.id).eq("user_id", uid).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from("pass_offers").select("id, title, details").eq("organisation_id", found.id).eq("active", true).order("created_at"),
        supabase.from("organisations").select("founding_business").eq("id", found.id).maybeSingle(),
      ]);
      if (!active) return;
      setSections({
        images: (images.data ?? []) as Section["images"],
        services: (services.data ?? []) as Section["services"],
        offers: (offers.data ?? []) as Section["offers"],
        passOffers: (passOffers.data ?? []) as Section["passOffers"],
      });
      setFounding(Boolean((badge.data as { founding_business: boolean } | null)?.founding_business));
      setRole((member.data as { member_role: string } | null)?.member_role ?? null);
    })();
    return () => {
      active = false;
    };
  }, [supabase, slug, previewToken, uid]);

  if (!supabase) return <Notice tone="info">{t.business.directory.unavailable}</Notice>;
  if (!slug || page === null) {
    return (
      <div className="rounded-xl bg-white p-6 shadow-sm">
        <p>{p.notFound}</p>
        <Link href={href(locale, "businesses")} className="mt-3 inline-block font-semibold text-teal-700 underline">{p.back}</Link>
      </div>
    );
  }
  if (page === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;

  // Listed from open data, with nobody from the business here yet.
  const unclaimed = !page.claimed && !page.preview && page.status === "published";
  const social = Object.entries(page.social_links ?? {}).filter(([k]) => (socialNetworks as readonly string[]).includes(k));
  const hasContact = page.telephone || page.email || page.website || page.address;
  const layout = asLayout(page.category?.layout);
  const config = layoutConfig(layout);
  const labels = t.business.layouts[layout];
  const showSamples = page.preview || (page.sample && Boolean(role));
  // Until the business adds its own photos, show its kind of business, labelled as illustrative.
  const theme = businessTheme(page.category);
  const banner = illustration(theme, page.id);
  const telHref = page.telephone ? `tel:${page.telephone.replace(/[^0-9+]/g, "")}` : null;
  const enquiryOpen = page.status === "published" && !role && page.takes_enquiries;
  const ctaHref = config.cta === "call" && telHref ? telHref : enquiryOpen ? "#enquiry" : telHref;

  const items = sections.services.length > 0 ? (
    <Items items={sections.services} layout={layout} title={labels.items} note={"note" in labels ? labels.note : undefined} t={t} />
  ) : showSamples ? (
    <Items
      items={(labels.samples as SampleText[]).map((x, i) => ({ id: `sample-${i}`, name: x.name, description: x.description ?? null, price_text: x.price ?? null, section: x.section ?? null, image_path: null }))}
      layout={layout} title={labels.items} note={"note" in labels ? labels.note : undefined} t={t} sample standIns={illustrations(theme)}
    />
  ) : null;
  const about = page.description ? (
    <section className="rounded-xl bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold text-sea-900">{p.about}</h2>
      <p className="mt-2 whitespace-pre-wrap text-slate-800">{page.description}</p>
    </section>
  ) : showSamples ? (
    <SampleBox title={p.about}><p>{t.business.preview.aboutSample}</p></SampleBox>
  ) : null;

  return (
    <article className="space-y-6">
      <Link href={href(locale, "businesses")} className="text-sm font-semibold text-teal-700 underline">← {p.back}</Link>
      {page.preview && (
        <div role="note" className="space-y-1 rounded-lg border border-teal-600 bg-teal-100 p-4 text-sm text-sea-900">
          <p className="font-semibold">{format(t.business.preview.banner, { name: page.name })}</p>
          <p>{t.business.preview.sampleNote}</p>
          {page.imported_source && <p>{format(t.business.preview.source, { source: page.imported_source })}</p>}
        </div>
      )}
      {page.status !== "published" && !page.preview && (
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {p.statusNote[page.status as Exclude<DirectoryStatus, "published">]}
        </p>
      )}
      <header className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        {page.cover_path && (
          // eslint-disable-next-line @next/next/no-img-element -- business cover from storage
          <img src={businessImageUrl(supabase, page.cover_path)} alt="" className="aspect-[3/1] w-full object-cover" />
        )}
        {!page.cover_path && !unclaimed && (
          <figure data-sample={showSamples ? "banner" : undefined}>
            <IllustrativePhoto photo={banner} t={t} className="aspect-[2/1] w-full sm:aspect-[3/1]" sizes="(min-width: 1152px) 70rem, 100vw" eager />
            <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-5 py-2 text-xs text-slate-600">
              {showSamples && <span className="text-sm"><ExampleBadge t={t} /> {t.business.preview.bannerSample}</span>}
              <PhotoCreditLine photo={banner} t={t} />
            </figcaption>
          </figure>
        )}
        <div className="flex flex-wrap items-start gap-4 p-5">
          {page.logo_path && (
            // eslint-disable-next-line @next/next/no-img-element -- business logo from storage
            <img src={businessImageUrl(supabase, page.logo_path)} alt="" className="h-20 w-20 rounded-lg object-cover ring-1 ring-slate-200" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap gap-1">{page.origin === "demo" && <DemoBadge t={t} />}{founding && <FoundingBadge t={t} />}{unclaimed && <UnclaimedBadge t={t} />}</div>
            <h1 className="text-3xl font-bold text-sea-900">{page.name}</h1>
            <p className="text-slate-600">
              {localName(page.category, locale)}
              {page.locality && <> · {localName(page.locality, locale)}</>}
            </p>
            {page.is_mainland && <p className="text-sm font-semibold text-sea-800">{p.mainlandNote}</p>}
            {unclaimed && <p className="pt-1 text-sm text-slate-700">{t.listings.notice}</p>}
            {page.summary && <p className="pt-1 text-lg text-slate-800">{page.summary}</p>}
          </div>
          <div className="flex flex-col items-end gap-2">
            {ctaHref && !role && <a href={ctaHref} className={buttonPrimary}>{labels.cta}</a>}
            {role && <Link href={manageHref(locale, page.id)} className={buttonSecondary}>{p.manage}</Link>}
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          {config.itemsFirst ? <>{items}{about}</> : <>{about}{items}</>}
          {sections.offers.length > 0 && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="text-xl font-bold text-sea-900">{p.offers}</h2>
              <ul className="mt-2 space-y-2">
                {sections.offers.map((o) => (
                  <li key={o.id} className="rounded-lg bg-sand-100 p-3">
                    <p className="font-semibold">{o.title}</p>
                    {o.details && <p className="text-sm text-slate-700">{o.details}</p>}
                    {o.valid_until && <p className="text-xs text-slate-600">{format(p.validUntil, { date: formatDay(o.valid_until, locale) })}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {puffinCard && sections.passOffers.length > 0 && (
            <section className="rounded-xl bg-white p-5 shadow-sm ring-2 ring-sun-400" data-pass-offers>
              <h2 className="text-xl font-bold text-sea-900">
                <Link className="underline decoration-sun-400 decoration-4 underline-offset-4" href={href(locale, "puffin-card")}>{t.pass.business.badge}</Link>
              </h2>
              <ul className="mt-2 space-y-2">
                {sections.passOffers.map((o) => (
                  <li key={o.id} className="rounded-lg bg-mint-100 p-3">
                    <p className="font-semibold">{o.title}</p>
                    {o.details && <p className="text-sm text-slate-700">{o.details}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {sections.images.length > 0 && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="text-xl font-bold text-sea-900">{p.gallery}</h2>
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {sections.images.map((img) => (
                  <li key={img.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- business photo from storage */}
                    <img src={businessImageUrl(supabase, img.storage_path)} alt={img.alt_text ?? ""} loading="lazy" className="aspect-square w-full rounded object-cover" />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {sections.images.length === 0 && showSamples && (
            <SampleBox title={p.gallery}>
              <p>{t.business.preview.photosSample}</p>
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {illustrations(theme).slice(0, 3).map((photo) => (
                  <li key={photo.key}>
                    <IllustrativePhoto photo={photo} t={t} className="aspect-square rounded" sizes="(min-width: 640px) 14rem, 50vw" />
                    <PhotoCreditLine photo={photo} t={t} className="mt-1 block truncate text-[11px] text-slate-500" />
                  </li>
                ))}
              </ul>
            </SampleBox>
          )}
          {enquiryOpen && (
            <Enquiry orgId={page.id} uid={uid ?? null} locale={locale} t={t} />
          )}
        </div>

        <aside className="space-y-4">
          {(hasContact || unclaimed) && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="text-lg font-bold text-sea-900">{p.contact}</h2>
              <dl className="mt-2 space-y-2 text-sm">
                {page.telephone && (
                  <div><dt className="font-medium text-slate-600">{p.telephone}</dt><dd><a className="text-teal-700 underline" href={`tel:${page.telephone.replace(/[^0-9+]/g, "")}`}>{page.telephone}</a></dd></div>
                )}
                {page.email && (
                  <div><dt className="font-medium text-slate-600">{p.email}</dt><dd><a className="break-all text-teal-700 underline" href={`mailto:${page.email}`}>{page.email}</a></dd></div>
                )}
                {page.website && (
                  <div><dt className="font-medium text-slate-600">{p.website}</dt><dd><a className="break-all text-teal-700 underline" href={page.website} rel="noopener noreferrer nofollow" target="_blank">{page.website.replace(/^https:\/\//, "")}</a></dd></div>
                )}
                {page.address && (
                  <div><dt className="font-medium text-slate-600">{p.address}</dt><dd className="whitespace-pre-wrap">{page.address}</dd></div>
                )}
              </dl>
              {unclaimed && <p className="mt-3 text-sm text-slate-600">{t.listings.contact}</p>}
            </section>
          )}
          {!unclaimed && <section className="rounded-xl bg-white p-5 text-sm shadow-sm">
            <h2 className="text-lg font-bold text-sea-900">{p.serves}</h2>
            <p className="mt-1">
              {page.serves_whole_island
                ? p.servesWholeIsland
                : [page.locality, ...page.service_localities].filter(Boolean).map((l) => localName(l, locale)).filter((v, i, a) => a.indexOf(v) === i).join(", ")}
            </p>
          </section>}
          {social.length > 0 && (
            <section className="rounded-xl bg-white p-5 text-sm shadow-sm">
              <h2 className="text-lg font-bold text-sea-900">{p.social}</h2>
              <ul className="mt-1 space-y-1">
                {social.map(([k, url]) => (
                  <li key={k}><a className="text-teal-700 underline" href={url} target="_blank" rel="noopener noreferrer nofollow">{socialLabels[k]}</a></li>
                ))}
              </ul>
            </section>
          )}
          <section className="space-y-2 text-xs text-slate-600">
            {page.last_verified_at && <p>{format(p.lastVerified, { date: formatDay(page.last_verified_at, locale) })}</p>}
            {page.imported_source && !page.preview && <p>{unclaimed ? <ListingSources t={t} only={page.imported_source} /> : format(p.imported, { source: page.imported_source })}</p>}
          </section>
          {unclaimed && !uid && !signUpsOpen(stage)
            ? <ClaimByInvitation t={t} businessName={page.name} />
            : page.status === "published" && !role && <Claim orgId={page.id} uid={uid ?? null} locale={locale} t={t} />}
          {unclaimed && <RemoveListing slug={page.slug} t={t} />}
          {page.preview && !role && previewToken && <Claim preview={{ slug: page.slug, token: previewToken }} uid={uid ?? null} locale={locale} t={t} />}
        </aside>
      </div>
      {page.status === "published" && !page.preview && !unclaimed && <div className="mt-6"><Reviews target="organisation" id={page.id} locale={locale} t={t} /></div>}
    </article>
  );
}

function Claim({ orgId, preview, uid, locale, t }: {
  orgId?: string; preview?: { slug: string; token: string }; uid: string | null; locale: Locale; t: Dictionary;
}) {
  const supabase = getSupabase()!;
  const [open, setOpen] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const c = t.business.claim;
  const pv = t.business.preview;
  if (!uid) {
    return preview ? (
      <section className="space-y-2 rounded-xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-sea-900">{pv.claimTitle}</h2>
        <p className="text-sm text-slate-700">{pv.claimIntro}</p>
        <SignInPrompt locale={locale} text={pv.signIn} />
      </section>
    ) : <SignInPrompt locale={locale} text={c.signIn} />;
  }
  if (!open && !preview) {
    return <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{c.open}</button>;
  }
  return (
    <form
      className="space-y-3 rounded-xl bg-white p-5 shadow-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = claimSchema.safeParse({ evidence, phone });
        if (!parsed.success) return setStatus({ ok: false, text: c.evidenceHint });
        const { error } = preview
          ? await supabase.rpc("business_claim_preview", { p_slug: preview.slug, p_token: preview.token, p_evidence: parsed.data.evidence, p_phone: parsed.data.phone || null })
          : await supabase.rpc("business_claim", { p_org: orgId, p_evidence: parsed.data.evidence, p_phone: parsed.data.phone || null });
        setStatus(error ? { ok: false, text: errorText(error) } : { ok: true, text: preview ? pv.claimSent : c.sent });
      }}
    >
      <h2 className="text-lg font-bold text-sea-900">{preview ? pv.claimTitle : c.title}</h2>
      <p className="text-sm text-slate-700">{preview ? pv.claimIntro : c.intro}</p>
      <label className={fieldLabel}>
        {c.evidence}
        <textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} rows={4} maxLength={2000} className={inputClass} aria-describedby="claim-hint" />
        <span id="claim-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{c.evidenceHint}</span>
      </label>
      <label className={fieldLabel}>
        {c.phone}
        <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} inputMode="tel" className={inputClass} />
      </label>
      {status?.ok ? null : <button type="submit" className={buttonPrimary}>{c.submit}</button>}
      {status && <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}
    </form>
  );
}

interface SentEnquiry {
  id: string;
  message: string;
  reply: string | null;
  created_at: string;
  replied_at: string | null;
}

function Enquiry({ orgId, uid, locale, t }: { orgId: string; uid: string | null; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState<SentEnquiry[]>([]);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const q = t.business.enquiry;

  const load = useCallback(async () => {
    if (!uid) return;
    const { data } = await supabase.from("business_enquiries").select("id, message, reply, created_at, replied_at")
      .eq("organisation_id", orgId).eq("sender_id", uid).order("created_at", { ascending: false }).limit(10);
    setSent((data ?? []) as SentEnquiry[]);
  }, [supabase, orgId, uid]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!uid) return <SignInPrompt locale={locale} text={q.signIn} />;
  return (
    <section id="enquiry" className="scroll-mt-4 rounded-xl bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold text-sea-900">{q.title}</h2>
      <p className="mt-1 text-sm text-slate-700">{q.intro}</p>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const parsed = enquirySchema.safeParse(message);
          if (!parsed.success) return setStatus({ ok: false, text: q.tooShort });
          const { error } = await supabase.rpc("business_send_enquiry", { p_org: orgId, p_message: parsed.data });
          if (error) return setStatus({ ok: false, text: errorText(error) });
          setMessage("");
          setStatus({ ok: true, text: q.sent });
          void load();
        }}
      >
        <label className={fieldLabel}>
          {q.message}
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={2000} className={inputClass} />
        </label>
        <button type="submit" className={buttonPrimary} disabled={message.trim().length < 10}>{q.send}</button>
        {status && <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}
      </form>
      {sent.length > 0 && (
        <div className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="font-semibold text-sea-900">{q.yours}</h3>
          <ul className="mt-2 space-y-3">
            {sent.map((s) => (
              <li key={s.id} className="rounded-lg bg-sand-100 p-3 text-sm">
                <p className="text-xs text-slate-600">{formatDay(s.created_at, locale)}</p>
                <p className="whitespace-pre-wrap">{s.message}</p>
                <p className="mt-2 font-semibold text-sea-900">{q.reply}</p>
                <p className="whitespace-pre-wrap">{s.reply ?? <span className="text-slate-500">{q.noReply}</span>}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ExampleBadge({ t }: { t: Dictionary }) {
  return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-900">{t.business.layouts.exampleBadge}</span>;
}

function SampleBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border-2 border-dashed border-amber-300 bg-white p-5 text-slate-600" data-sample="true">
      <h2 className="text-xl font-bold text-sea-900">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** The page's items, laid out for its niche: menus grouped by section, products and rooms as cards, services as a list. */
function Items({ items, layout, title, note, t, sample = false, standIns }: {
  items: PageItem[]; layout: PageLayout; title: string; note?: string; t: Dictionary; sample?: boolean; standIns?: ContentPhoto[];
}) {
  const supabase = getSupabase()!;
  const config = layoutConfig(layout);
  const badge = sample ? <ExampleBadge t={t} /> : null;
  const price = (s: PageItem) => s.price_text && <p className="shrink-0 font-semibold text-teal-700">{s.price_text}</p>;
  const frame = sample ? "rounded-xl border-2 border-dashed border-amber-300 bg-white p-5 shadow-sm" : "rounded-xl bg-white p-5 shadow-sm";
  const row = (s: PageItem) => (
    <li key={s.id} className="flex justify-between gap-3 py-2">
      <div>
        <p className="font-semibold">{s.name} {badge}</p>
        {s.description && <p className="text-sm text-slate-600">{s.description}</p>}
      </div>
      {price(s)}
    </li>
  );
  return (
    <section className={frame} data-layout={layout} data-sample={sample || undefined}>
      <h2 className="text-xl font-bold text-sea-900">{title}</h2>
      {note && <p className="mt-1 text-sm text-slate-600">{note}</p>}
      {config.cards ? (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {items.map((s, i) => {
            const stand = standIns?.[i % standIns.length];
            return (
            <li key={s.id} className="overflow-hidden rounded-lg ring-1 ring-slate-200">
              {s.image_path ? (
                // eslint-disable-next-line @next/next/no-img-element -- business photo from storage
                <img src={businessImageUrl(supabase, s.image_path)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
              ) : stand ? (
                <>
                  <IllustrativePhoto photo={stand} t={t} className="aspect-[4/3] w-full" sizes="(min-width: 640px) 22rem, 100vw" />
                  <PhotoCreditLine photo={stand} t={t} className="block truncate px-3 pt-1 text-[11px] text-slate-500" />
                </>
              ) : null}
              <div className="flex justify-between gap-3 p-3">
                <div>
                  <p className="font-semibold">{s.name} {badge}</p>
                  {s.description && <p className="text-sm text-slate-600">{s.description}</p>}
                </div>
                {price(s)}
              </div>
            </li>
            );
          })}
        </ul>
      ) : config.grouped ? (
        <div className="mt-2 space-y-4">
          {groupItems(items).map((g) => (
            <div key={g.section ?? "_"}>
              {g.section && <h3 className="border-b border-slate-200 pb-1 font-semibold text-sea-800">{g.section}</h3>}
              <ul className="divide-y divide-slate-100">{g.items.map(row)}</ul>
            </div>
          ))}
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">{items.map(row)}</ul>
      )}
    </section>
  );
}
