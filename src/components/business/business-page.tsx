"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { businessImageUrl, manageHref } from "@/components/business/shared";
import { DemoBadge, fieldLabel, formatDay, localName, SignInPrompt, useMemberId, type Named } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import { claimSchema, enquirySchema, socialNetworks, type DirectoryStatus } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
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
  category: (Named & { slug: string }) | null;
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
  services: { id: string; name: string; description: string | null; price_text: string | null }[];
  offers: { id: string; title: string; details: string | null; valid_until: string | null }[];
}

const socialLabels: Record<string, string> = {
  facebook: "Facebook", instagram: "Instagram", x: "X", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube",
};

export function BusinessPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const slug = useSearchParams().get("slug") ?? "";
  const uid = useMemberId(supabase);
  const [page, setPage] = useState<PageData | null | undefined>(undefined);
  const [sections, setSections] = useState<Section>({ images: [], services: [], offers: [] });
  const [role, setRole] = useState<string | null>(null);
  const p = t.business.page;

  useEffect(() => {
    if (!supabase || !slug || uid === undefined) return;
    let active = true;
    void (async () => {
      const { data } = await supabase.rpc("business_page", { p_slug: slug });
      if (!active) return;
      const found = (data ?? null) as PageData | null;
      setPage(found);
      if (!found) return;
      // Sections are only returned while the business's plan includes them (row-level security).
      const [images, services, offers, member] = await Promise.all([
        supabase.from("business_images").select("id, storage_path, alt_text").eq("organisation_id", found.id).order("position"),
        supabase.from("business_services").select("id, name, description, price_text").eq("organisation_id", found.id).order("position"),
        supabase.from("business_offers").select("id, title, details, valid_until").eq("organisation_id", found.id).order("created_at"),
        uid ? supabase.from("organisation_members").select("member_role").eq("organisation_id", found.id).eq("user_id", uid).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      if (!active) return;
      setSections({
        images: (images.data ?? []) as Section["images"],
        services: (services.data ?? []) as Section["services"],
        offers: (offers.data ?? []) as Section["offers"],
      });
      setRole((member.data as { member_role: string } | null)?.member_role ?? null);
    })();
    return () => {
      active = false;
    };
  }, [supabase, slug, uid]);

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

  const social = Object.entries(page.social_links ?? {}).filter(([k]) => (socialNetworks as readonly string[]).includes(k));
  const hasContact = page.telephone || page.email || page.website || page.address;

  return (
    <article className="space-y-6">
      <Link href={href(locale, "businesses")} className="text-sm font-semibold text-teal-700 underline">← {p.back}</Link>
      {page.status !== "published" && (
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {p.statusNote[page.status as Exclude<DirectoryStatus, "published">]}
        </p>
      )}
      <header className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        {page.cover_path && (
          // eslint-disable-next-line @next/next/no-img-element -- business cover from storage
          <img src={businessImageUrl(supabase, page.cover_path)} alt="" className="aspect-[3/1] w-full object-cover" />
        )}
        <div className="flex flex-wrap items-start gap-4 p-5">
          {page.logo_path && (
            // eslint-disable-next-line @next/next/no-img-element -- business logo from storage
            <img src={businessImageUrl(supabase, page.logo_path)} alt="" className="h-20 w-20 rounded-lg object-cover ring-1 ring-slate-200" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap gap-1">{page.origin === "demo" && <DemoBadge t={t} />}</div>
            <h1 className="text-3xl font-bold text-sea-900">{page.name}</h1>
            <p className="text-slate-600">
              {localName(page.category, locale)}
              {page.locality && <> · {localName(page.locality, locale)}</>}
            </p>
            {page.is_mainland && <p className="text-sm font-semibold text-sea-800">{p.mainlandNote}</p>}
            {page.summary && <p className="pt-1 text-lg text-slate-800">{page.summary}</p>}
          </div>
          {role && (
            <Link href={manageHref(locale, page.id)} className={buttonSecondary}>{p.manage}</Link>
          )}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          {page.description && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="text-xl font-bold text-sea-900">{p.about}</h2>
              <p className="mt-2 whitespace-pre-wrap text-slate-800">{page.description}</p>
            </section>
          )}
          {sections.services.length > 0 && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="text-xl font-bold text-sea-900">{p.services}</h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {sections.services.map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <div>
                      <p className="font-semibold">{s.name}</p>
                      {s.description && <p className="text-sm text-slate-600">{s.description}</p>}
                    </div>
                    {s.price_text && <p className="font-semibold text-teal-700">{s.price_text}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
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
          {page.status === "published" && !role && page.takes_enquiries && (
            <Enquiry orgId={page.id} uid={uid ?? null} locale={locale} t={t} />
          )}
        </div>

        <aside className="space-y-4">
          {hasContact && (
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
            </section>
          )}
          <section className="rounded-xl bg-white p-5 text-sm shadow-sm">
            <h2 className="text-lg font-bold text-sea-900">{p.serves}</h2>
            <p className="mt-1">
              {page.serves_whole_island
                ? p.servesWholeIsland
                : [page.locality, ...page.service_localities].filter(Boolean).map((l) => localName(l, locale)).filter((v, i, a) => a.indexOf(v) === i).join(", ")}
            </p>
          </section>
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
            {page.imported_source && <p>{format(p.imported, { source: page.imported_source })}</p>}
            {!page.claimed && <p>{p.unclaimed}</p>}
          </section>
          {page.status === "published" && !role && <Claim orgId={page.id} uid={uid ?? null} locale={locale} t={t} />}
        </aside>
      </div>
    </article>
  );
}

function Claim({ orgId, uid, locale, t }: { orgId: string; uid: string | null; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const [open, setOpen] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const c = t.business.claim;
  if (!uid) return <SignInPrompt locale={locale} text={c.signIn} />;
  if (!open) {
    return <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{c.open}</button>;
  }
  return (
    <form
      className="space-y-3 rounded-xl bg-white p-5 shadow-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = claimSchema.safeParse({ evidence, phone });
        if (!parsed.success) return setStatus({ ok: false, text: c.evidenceHint });
        const { error } = await supabase.rpc("business_claim", { p_org: orgId, p_evidence: parsed.data.evidence, p_phone: parsed.data.phone || null });
        setStatus(error ? { ok: false, text: errorText(error) } : { ok: true, text: c.sent });
      }}
    >
      <h2 className="text-lg font-bold text-sea-900">{c.title}</h2>
      <p className="text-sm text-slate-700">{c.intro}</p>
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
    <section className="rounded-xl bg-white p-5 shadow-sm">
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
