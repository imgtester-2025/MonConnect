"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FoundingAdmin } from "@/components/admin/founding";
import { PriceSettings } from "@/components/admin/prices";
import { DonationsAdmin } from "@/components/admin/donations";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass, Notice } from "@/components/auth/field";
import { businessHref, creativeStorageUrl, DirectoryStatusBadge } from "@/components/business/shared";
import { RemoveBusiness } from "@/components/business/remove-business";
import { DemoBadge } from "@/components/marketplace/shared";
import { useSiteState } from "@/components/site-state";
import { isValidReason } from "@/lib/admin/access";
import { adminCampaignActions, creativeSrc, formatPence, ilikeTerm, isoFromLocal, isPlanLive, type CampaignStatus, type DirectoryStatus } from "@/lib/business/model";
import { advertState } from "@/lib/business/advert-maker";
import { poundsToPence } from "@/lib/donations";
import { format, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** Administrator tools for claims, campaigns, complimentary plans and duplicates. Every RPC re-checks admin + MFA. */
export function AdminCommercial() {
  const { t } = useAdmin();
  return (
    <>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{t.admin.commercial.intro}</p>
      <AdminTools section="commercial" panels={{
        claims: <Claims />, adverts: <Campaigns />, founding: <FoundingAdmin />, prices: <PriceSettings />,
        codes: <DiscountCodes />, plans: <Complimentary />, charity: <Charity />, businesses: <Businesses />,
      }} />
    </>
  );
}

interface ClaimRow {
  id: string;
  evidence: string;
  contact_phone: string | null;
  created_at: string;
  origin: "genuine" | "demo";
  organisation: { id: string; name: string; slug: string } | null;
  claimant: { display_name: string } | null;
}

function Claims() {
  const { supabase, t, locale } = useAdmin();
  const c = t.admin.commercial;
  const [rows, setRows] = useState<ClaimRow[] | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("business_claims")
      .select("id, evidence, contact_phone, created_at, origin, organisation:organisations(id, name, slug), claimant:profiles(display_name)")
      .eq("status", "pending").order("created_at");
    if (error) feedback.fail(error);
    setRows((data ?? []) as unknown as ClaimRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{c.claimsTitle}</h2>
      {feedback.node}
      {rows === null ? <p className="mt-2 text-slate-600">{t.admin.common.loading}</p> : rows.length === 0 ? (
        <p className="mt-2 text-slate-600">{c.noClaims}</p>
      ) : (
        <ul className="mt-3 space-y-4">
          {rows.map((r) => <ClaimItem key={r.id} row={r} locale={locale} onDone={async (msg) => { feedback.ok(msg); await load(); }} onFail={feedback.fail} />)}
        </ul>
      )}
    </section>
  );
}

function ClaimItem({ row, locale, onDone, onFail }: { row: ClaimRow; locale: Locale; onDone: (m: string) => Promise<void>; onFail: (e: unknown) => void }) {
  const { supabase, t } = useAdmin();
  const c = t.admin.commercial;
  const [note, setNote] = useState("");
  async function decide(approve: boolean) {
    const { error } = await supabase.rpc("admin_decide_claim", { p_claim: row.id, p_approve: approve, p_note: note });
    if (error) return onFail(error);
    await onDone(c.claimDecided);
  }
  return (
    <li className="rounded-lg border border-slate-200 p-3">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {row.origin === "demo" && <DemoBadge t={t} />}
        {row.organisation && <Link className="text-teal-700 underline" href={businessHref(locale, row.organisation.slug)}>{row.organisation.name}</Link>}
      </p>
      <p className="text-sm text-slate-600">{format(c.claimant, { name: row.claimant?.display_name ?? "—" })} · {formatDate(row.created_at, locale)}</p>
      <p className="mt-2 text-sm font-medium">{c.evidence}</p>
      <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{row.evidence}</p>
      {row.contact_phone && <p className="mt-1 text-sm">{c.phone}: {row.contact_phone}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <ReasonField t={t} value={note} onChange={setNote} id={`claim-${row.id}`} />
        <button type="button" className={buttonPrimary} disabled={!isValidReason(note)} onClick={() => void decide(true)}>{c.approveClaim}</button>
        <button type="button" className={buttonSecondary} disabled={!isValidReason(note)} onClick={() => void decide(false)}>{c.rejectClaim}</button>
      </div>
    </li>
  );
}

interface CampaignRow {
  id: string;
  name: string;
  placement_code: string;
  status: CampaignStatus;
  starts_at: string;
  ends_at: string;
  booked_by_admin: boolean;
  automatic: boolean;
  any_space: boolean;
  ready_at: string | null;
  waiting_since: string | null;
  origin: "genuine" | "demo";
  organisation: { name: string; slug: string } | null;
  ads: { id: string; image_path: string; width: number; height: number; alt_text: string; destination_url: string }[];
}

function Campaigns() {
  const { supabase, t } = useAdmin();
  const c = t.admin.commercial;
  const [filter, setFilter] = useState<"pending" | "live">("pending");
  const [rows, setRows] = useState<CampaignRow[] | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const statuses = filter === "pending" ? ["pending_review"] : ["approved", "paused"];
    const { data, error } = await supabase.from("advertising_campaigns")
      .select("id, name, placement_code, status, starts_at, ends_at, booked_by_admin, automatic, any_space, ready_at, waiting_since, origin, organisation:organisations(name, slug), ads:advertisements(id, image_path, width, height, alt_text, destination_url)")
      .in("status", statuses).order("starts_at");
    if (error) feedback.fail(error);
    setRows((data ?? []) as unknown as CampaignRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-sea-900">{c.campaignsTitle}</h2>
        <div className="flex gap-1" role="group">
          {(["pending", "live"] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={filter === f ? buttonPrimary : buttonSecondary}>
              {f === "pending" ? c.filterPending : c.filterLive}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-700">{t.adverts.admin.intro}</p>
      {feedback.node}
      {rows === null ? <p className="mt-2 text-slate-600">{t.admin.common.loading}</p> : rows.length === 0 ? (
        <p className="mt-2 text-slate-600">{c.noCampaigns}</p>
      ) : (
        <ul className="mt-3 space-y-4">
          {rows.map((r) => <CampaignItem key={r.id} row={r} onDone={async () => { feedback.ok(c.campaignUpdated); await load(); }} onFail={feedback.fail} />)}
        </ul>
      )}
    </section>
  );
}

function CampaignItem({ row, onDone, onFail }: { row: CampaignRow; onDone: () => Promise<void>; onFail: (e: unknown) => void }) {
  const { supabase, t, locale } = useAdmin();
  const c = t.admin.commercial;
  const [note, setNote] = useState("");
  async function act(action: string) {
    const { error } = await supabase.rpc("admin_campaign_action", { p_campaign: row.id, p_action: action, p_note: note || null });
    if (error) return onFail(error);
    setNote("");
    await onDone();
  }
  return (
    <li className="rounded-lg border border-slate-200 p-3">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {row.origin === "demo" && <DemoBadge t={t} />}
        {row.name}
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{t.adverts.states[advertState(row) as keyof typeof t.adverts.states]}</span>
        {row.automatic && <span className="rounded bg-mint-100 px-1.5 py-0.5 text-xs text-sea-900">{t.adverts.admin.automatic}</span>}
        {row.booked_by_admin && <span className="rounded bg-sea-100 px-1.5 py-0.5 text-xs text-sea-800">{c.booked}</span>}
      </p>
      <p className="text-sm text-slate-600">
        {row.organisation && <Link className="text-teal-700 underline" href={businessHref(locale, row.organisation.slug)}>{row.organisation.name}</Link>}
        {" · "}{c.placement}: {row.any_space && (row.status === "pending_review" || row.waiting_since) ? t.adverts.admin.anySpace : row.placement_code}
        {!row.automatic && <> · {format(c.dates, { start: formatDate(row.starts_at, locale), end: formatDate(row.ends_at, locale) })}</>}
      </p>
      <ul className="mt-2 flex flex-wrap gap-3">
        {row.ads.map((ad) => (
          <li key={ad.id} className="text-xs text-slate-600">
            {/* eslint-disable-next-line @next/next/no-img-element -- advert creative under review */}
            <img src={creativeSrc(ad.image_path, (p) => creativeStorageUrl(supabase, p))} alt={ad.alt_text} style={{ maxHeight: 100, width: "auto" }} className="rounded ring-1 ring-slate-200" />
            <p>{ad.width}×{ad.height} · “{ad.alt_text}”</p>
            <p className="break-all">{ad.destination_url}</p>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-2">
        <ReasonField t={t} value={note} onChange={setNote} id={`camp-${row.id}`} />
        <div className="flex flex-wrap gap-2">
          {adminCampaignActions(row.status).map((a) => (
            <button key={a} type="button" className={a === "approve" ? buttonPrimary : buttonSecondary}
              disabled={a !== "approve" && !isValidReason(note)} onClick={() => void act(a)}>
              {c.actions[a]}
            </button>
          ))}
          {!row.booked_by_admin && !row.automatic && (
            <button type="button" className={buttonSecondary} disabled={!isValidReason(note)} onClick={() => void act("book")}>{c.book}</button>
          )}
        </div>
      </div>
    </li>
  );
}

interface OrgPick {
  id: string;
  name: string;
  slug: string;
  directory_status: DirectoryStatus;
  origin: "genuine" | "demo";
}

function OrgPicker({ label, value, onChange, id }: { label: string; value: OrgPick | null; onChange: (o: OrgPick | null) => void; id: string }) {
  const { supabase, t } = useAdmin();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<OrgPick[]>([]);
  useEffect(() => {
    const term = ilikeTerm(q);
    if (term.length < 2) return setResults([]);
    const timer = setTimeout(() => {
      void supabase.from("organisations").select("id, name, slug, directory_status, origin").is("deleted_at", null)
        .ilike("name", `%${term}%`).order("name").limit(8).then(({ data }) => setResults((data ?? []) as OrgPick[]));
    }, 250);
    return () => clearTimeout(timer);
  }, [supabase, q]);
  if (value) {
    return (
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-1 flex items-center gap-2">
          {value.origin === "demo" && <DemoBadge t={t} />}
          <span className="font-semibold">{value.name}</span>
          <DirectoryStatusBadge t={t} status={value.directory_status} />
          <button type="button" className="text-sm text-teal-700 underline" onClick={() => onChange(null)}>{t.admin.common.cancel}</button>
        </p>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.commercial.findBusiness} className={inputClass} />
      {results.length > 0 && (
        <ul className="mt-1 rounded-md border border-slate-200 bg-white">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" className="block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => { onChange(r); setQ(""); }}>
                {r.name} <span className="text-slate-500">({t.business.dashboard.statuses[r.directory_status]})</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface SubRow {
  id: string;
  plan_code: string;
  status: string;
  source: "stripe" | "manual";
  current_period_end: string | null;
  origin: "genuine" | "demo";
  organisation: { name: string } | null;
}

function Complimentary() {
  const { supabase, t, locale } = useAdmin();
  const c = t.admin.commercial;
  const [plans, setPlans] = useState<{ code: string; name_en: string; name_cy: string }[]>([]);
  const [subs, setSubs] = useState<SubRow[] | null>(null);
  const [org, setOrg] = useState<OrgPick | null>(null);
  const [plan, setPlan] = useState("");
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [endReason, setEndReason] = useState("");
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([
      supabase.from("subscription_plans").select("code, name_en, name_cy").neq("code", "basic").order("rank"),
      supabase.from("subscriptions").select("id, plan_code, status, source, current_period_end, origin, organisation:organisations(name)")
        .in("status", ["active", "trialing", "past_due", "complimentary"]).order("created_at", { ascending: false }).limit(100),
    ]);
    setPlans((p.data ?? []) as typeof plans);
    setSubs(((s.data ?? []) as unknown as SubRow[]).filter((x) => isPlanLive(x)));
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{c.plansTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{c.plansIntro}</p>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!org) return;
          const { error } = await supabase.rpc("admin_grant_complimentary", { p_org: org.id, p_plan: plan, p_until: isoFromLocal(until), p_reason: reason });
          if (error) return feedback.fail(error);
          feedback.ok(c.granted);
          setOrg(null);
          setReason("");
          await load();
        }}
      >
        <OrgPicker label={c.business} value={org} onChange={setOrg} id="comp-org" />
        <label className="block text-sm font-medium">
          {c.plan}
          <select value={plan} onChange={(e) => setPlan(e.target.value)} className={inputClass}>
            <option value="">{c.choose}</option>
            {plans.map((p) => <option key={p.code} value={p.code}>{locale === "cy" ? p.name_cy : p.name_en}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">
          {c.until}
          <input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} className={inputClass} />
        </label>
        <ReasonField t={t} value={reason} onChange={setReason} id="comp-reason" />
        <div className="sm:col-span-2">
          <button type="submit" className={buttonPrimary} disabled={!org || !plan || !isValidReason(reason)}>{c.grant}</button>
        </div>
      </form>
      {feedback.node}
      <h3 className="mt-5 font-semibold text-sea-900">{c.current}</h3>
      {subs === null ? <p className="text-slate-600">{t.admin.common.loading}</p> : subs.length === 0 ? (
        <p className="text-slate-600">{c.noPlans}</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {subs.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-wrap items-center gap-2">
                  {s.origin === "demo" && <DemoBadge t={t} />}
                  <span className="font-semibold">{s.organisation?.name}</span>
                  {plans.find((p) => p.code === s.plan_code)?.[locale === "cy" ? "name_cy" : "name_en"] ?? s.plan_code}
                  · {t.business.plan.status[s.status as keyof typeof t.business.plan.status] ?? s.status} · {c.source[s.source]}
                  {s.current_period_end && <> · {formatDate(s.current_period_end, locale)}</>}
                </span>
                {s.source === "manual" && (
                  <button type="button" className={buttonSecondary} disabled={!isValidReason(endReason)}
                    onClick={async () => {
                      const { error } = await supabase.rpc("admin_end_complimentary", { p_subscription: s.id, p_reason: endReason });
                      if (error) return feedback.fail(error);
                      feedback.ok(c.ended);
                      await load();
                    }}>{c.endPlan}</button>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-2 max-w-md"><ReasonField t={t} value={endReason} onChange={setEndReason} id="comp-end-reason" /></div>
        </>
      )}
    </section>
  );
}

function Businesses() {
  const { supabase, t, locale } = useAdmin();
  const c = t.admin.commercial;
  const [target, setTarget] = useState<OrgPick | null>(null);
  const [reason, setReason] = useState("");
  const [keep, setKeep] = useState<OrgPick | null>(null);
  const [dupe, setDupe] = useState<OrgPick | null>(null);
  const [mergeReason, setMergeReason] = useState("");
  const feedback = useFeedback(t);

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{c.businessesTitle}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <OrgPicker label={c.business} value={target} onChange={setTarget} id="status-org" />
        <ReasonField t={t} value={reason} onChange={setReason} id="status-reason" />
      </div>
      {target && (
        <button
          type="button"
          className={`${buttonSecondary} mt-2`}
          disabled={!isValidReason(reason) || !["published", "suspended"].includes(target.directory_status)}
          onClick={async () => {
            const suspend = target.directory_status !== "suspended";
            const { error } = await supabase.rpc("moderation_set_business_status", { p_org: target.id, p_suspend: suspend, p_reason: reason });
            if (error) return feedback.fail(error);
            feedback.ok(c.statusChanged);
            setTarget({ ...target, directory_status: suspend ? "suspended" : "published" });
            setReason("");
          }}
        >
          {target.directory_status === "suspended" ? c.restore : c.suspend}
        </button>
      )}
      {target && (
        <div className="mt-3">
          <RemoveBusiness key={target.id} supabase={supabase} business={target} locale={locale} t={t} admin
            onRemoved={() => { setTarget(null); setReason(""); feedback.ok(t.business.removal.done); }} />
        </div>
      )}

      <h3 className="mt-6 font-semibold text-sea-900">{c.mergeTitle}</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <OrgPicker label={c.keep} value={keep} onChange={setKeep} id="merge-keep" />
        <OrgPicker label={c.duplicate} value={dupe} onChange={setDupe} id="merge-dupe" />
        <ReasonField t={t} value={mergeReason} onChange={setMergeReason} id="merge-reason" />
      </div>
      <button
        type="button"
        className={`${buttonSecondary} mt-2`}
        disabled={!keep || !dupe || keep.id === dupe.id || !isValidReason(mergeReason)}
        onClick={async () => {
          const { error } = await supabase.rpc("admin_merge_organisations", { p_keep: keep!.id, p_remove: dupe!.id, p_reason: mergeReason });
          if (error) return feedback.fail(error);
          feedback.ok(c.merged);
          setDupe(null);
          setMergeReason("");
        }}
      >
        {c.merge}
      </button>
      {feedback.node}
    </section>
  );
}

interface RepeatRow {
  organisation_id: string;
  name: string;
  origin: "genuine" | "demo";
  campaigns_run: number;
  live_codes: number;
}

interface CodeRow {
  code: string;
  percent_off: number;
  applies_to: "advertising" | "directory" | "any";
  duration: "once" | "repeating" | "forever";
  duration_months: number | null;
  max_redemptions: number | null;
  times_redeemed: number;
  expires_at: string | null;
  active: boolean;
  origin: "genuine" | "demo";
  stripe_promotion_code_id: string | null;
  organisation: { name: string } | null;
}

function DiscountCodes() {
  const { supabase, t, locale } = useAdmin();
  const c = t.admin.commercial;
  const [repeat, setRepeat] = useState<RepeatRow[] | null>(null);
  const [codes, setCodes] = useState<CodeRow[] | null>(null);
  const [org, setOrg] = useState<OrgPick | null>(null);
  const [percent, setPercent] = useState("10");
  const [appliesTo, setAppliesTo] = useState<CodeRow["applies_to"]>("advertising");
  const [duration, setDuration] = useState<CodeRow["duration"]>("once");
  const [months, setMonths] = useState("3");
  const [maxUses, setMaxUses] = useState("1");
  const [expires, setExpires] = useState("");
  const [reason, setReason] = useState("");
  const [toggleReason, setToggleReason] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const [r, k] = await Promise.all([
      supabase.rpc("admin_repeat_advertisers"),
      supabase.from("promo_codes")
        .select("code, percent_off, applies_to, duration, duration_months, max_redemptions, times_redeemed, expires_at, active, origin, stripe_promotion_code_id, organisation:organisations(name)")
        .order("created_at", { ascending: false }).limit(100),
    ]);
    if (r.error) feedback.fail(r.error);
    setRepeat((r.data ?? []) as RepeatRow[]);
    setCodes((k.data ?? []) as unknown as CodeRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  // The code is already saved, so a problem here is reported beside the result rather than instead of it.
  async function copyToStripe(code: string, done: string, problem = c.stripeFailed) {
    const { data, error } = await supabase.functions.invoke("promo-sync", { body: {} });
    const failed = Boolean(error) || !data || (data as { failed: string[] }).failed.includes(code);
    feedback.ok(failed ? `${done.replace(/\.$/, "")}. ${problem}` : done);
  }

  const pct = Number(percent);
  const valid = Number.isInteger(pct) && pct >= 1 && pct <= 100 && isValidReason(reason)
    && (duration !== "repeating" || (Number(months) >= 1 && Number(months) <= 36))
    && (maxUses === "" || Number(maxUses) >= 1);

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{c.codesTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{c.codesIntro}</p>

      <h3 className="mt-4 font-semibold text-sea-900">{c.repeatTitle}</h3>
      {repeat === null ? <p className="text-slate-600">{t.admin.common.loading}</p> : repeat.length === 0 ? (
        <p className="text-sm text-slate-600">{c.repeatNone}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {repeat.map((r) => (
            <li key={r.organisation_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="flex flex-wrap items-center gap-2">
                {r.origin === "demo" && <DemoBadge t={t} />}
                <span className="font-semibold">{r.name}</span>
                · {format(c.repeatLine, { count: Number(r.campaigns_run) })} · {format(c.liveCodes, { count: Number(r.live_codes) })}
              </span>
              <button type="button" className={buttonSecondary}
                onClick={() => setOrg({ id: r.organisation_id, name: r.name, slug: "", directory_status: "published", origin: r.origin })}>
                {c.createFor}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="mt-4 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const { data, error } = await supabase.rpc("admin_create_promo_code", {
            p_org: org?.id ?? null, p_percent: pct, p_applies_to: appliesTo, p_duration: duration,
            p_months: duration === "repeating" ? Number(months) : null, p_max: maxUses ? Number(maxUses) : null,
            p_expires: isoFromLocal(expires), p_reason: reason,
          });
          if (error) return feedback.fail(error);
          await copyToStripe(String(data), format(org ? c.codeCreated : c.codeCreatedOpen, { code: String(data) }));
          setReason("");
          setOrg(null);
          await load();
        }}
      >
        <div>
          <OrgPicker label={c.business} value={org} onChange={setOrg} id="code-org" />
          {!org && <p className="mt-0.5 text-xs text-slate-500">{c.anyBusiness}</p>}
        </div>
        <label className="block text-sm font-medium">
          {c.percent}
          <input type="number" min={1} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} className={inputClass} />
        </label>
        <label className="block text-sm font-medium">
          {c.appliesTo}
          <select value={appliesTo} onChange={(e) => setAppliesTo(e.target.value as CodeRow["applies_to"])} className={inputClass}>
            {(["advertising", "directory", "any"] as const).map((v) => <option key={v} value={v}>{c.appliesOptions[v]}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <label className="block text-sm font-medium">
            {c.duration}
            <select value={duration} onChange={(e) => setDuration(e.target.value as CodeRow["duration"])} className={inputClass}>
              {(["once", "repeating", "forever"] as const).map((v) => <option key={v} value={v}>{c.durationOptions[v]}</option>)}
            </select>
          </label>
          {duration === "repeating" && (
            <label className="block text-sm font-medium">
              {c.months}
              <input type="number" min={1} max={36} value={months} onChange={(e) => setMonths(e.target.value)} className={inputClass} />
            </label>
          )}
        </div>
        <label className="block text-sm font-medium">
          {c.maxUses}
          <input type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className={inputClass} />
        </label>
        <label className="block text-sm font-medium">
          {c.expires}
          <input type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} className={inputClass} />
        </label>
        <ReasonField t={t} value={reason} onChange={setReason} id="code-reason" />
        <div className="sm:col-span-2">
          <button type="submit" className={buttonPrimary} disabled={!valid}>{c.createCode}</button>
        </div>
      </form>
      {feedback.node}

      <h3 className="mt-5 font-semibold text-sea-900">{c.codesList}</h3>
      {codes === null ? <p className="text-slate-600">{t.admin.common.loading}</p> : codes.length === 0 ? (
        <p className="text-sm text-slate-600">{c.noCodes}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-600">{c.codeReasonHint}</p>
          <div className="mt-2 max-w-md"><ReasonField t={t} value={toggleReason} onChange={setToggleReason} id="code-toggle-reason" /></div>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {codes.map((k) => (
              <li key={k.code} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                  {k.origin === "demo" && <DemoBadge t={t} />}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold">{k.code}</code>
                  {k.percent_off}% · {c.appliesOptions[k.applies_to]} · {k.organisation?.name ?? c.allBusinesses}
                  · {k.max_redemptions === null ? format(c.usesUnlimited, { used: k.times_redeemed }) : format(c.usesOf, { used: k.times_redeemed, max: k.max_redemptions })}
                  {k.expires_at && <> · {formatDate(k.expires_at, locale)}</>}
                  {!k.active ? <span className="rounded bg-alert-100 px-1.5 py-0.5 text-xs text-alert-700">{c.inactive}</span>
                    : k.origin !== "demo" && <span className="text-xs text-slate-600">· {k.stripe_promotion_code_id ? c.stripeReady : c.stripeWaiting}</span>}
                </span>
                <span className="flex flex-wrap gap-2">
                  <button type="button" className={buttonSecondary} disabled={!isValidReason(toggleReason)}
                    onClick={async () => {
                      const { error } = await supabase.rpc("admin_set_promo_active", { p_code: k.code, p_active: !k.active, p_reason: toggleReason });
                      if (error) return feedback.fail(error);
                      await copyToStripe(k.code, c.codeChanged);
                      await load();
                    }}>
                    {k.active ? c.disable : c.enable}
                  </button>
                  <button type="button" className={buttonSecondary} disabled={!isValidReason(toggleReason)} aria-expanded={deleting === k.code}
                    onClick={() => setDeleting(deleting === k.code ? null : k.code)}>
                    {c.deleteCode}
                  </button>
                </span>
                {deleting === k.code && (
                  <div className="w-full rounded-lg bg-alert-100 p-3 text-alert-700" data-delete-code>
                    <p className="font-semibold">{format(c.deleteConfirm, { code: k.code })}</p>
                    <p>{c.deleteNote}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={buttonPrimary} disabled={!isValidReason(toggleReason)}
                        onClick={async () => {
                          const { error } = await supabase.rpc("admin_delete_promo_code", { p_code: k.code, p_reason: toggleReason });
                          if (error) return feedback.fail(error);
                          setDeleting(null);
                          await copyToStripe(k.code, format(c.codeDeleted, { code: k.code }), c.deleteStripeFailed);
                          await load();
                        }}>
                        {c.deleteYes}
                      </button>
                      <button type="button" className={buttonSecondary} onClick={() => setDeleting(null)}>{c.deleteNo}</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Charity() {
  const { charity } = useSiteState();
  const { supabase, t, locale } = useAdmin();
  const c = t.admin.commercial;
  const thisYear = new Date().getFullYear();
  const today = new Date().toISOString().slice(0, 10);
  const [flag, setFlag] = useState<boolean | null>(null);
  const [tally, setTally] = useState<{ year: number; revenue_pence: number; pledged_pence: number; donated_pence: number } | null>(null);
  const [year, setYear] = useState(String(thisYear));
  const [nameEn, setNameEn] = useState("");
  const [nameCy, setNameCy] = useState("");
  const [number, setNumber] = useState("");
  const [website, setWebsite] = useState("");
  const [about, setAbout] = useState({ en: "", cy: "" });
  const [agreedOn, setAgreedOn] = useState("");
  const [saved, setSaved] = useState({ numbered: false, agreed: false });
  const [donation, setDonation] = useState({ amount: "", date: today, reference: "" });
  const [income, setIncome] = useState({ amount: "", date: today, description: "" });
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const [f, tl, cy] = await Promise.all([
      supabase.from("feature_flags").select("enabled").eq("key", "charity.tally_public").maybeSingle(),
      supabase.rpc("charity_tally"),
      supabase.from("charity_years").select("name_en, name_cy, registered_number, website, description_en, description_cy, agreed_on").eq("year", Number(year)).maybeSingle(),
    ]);
    setFlag(Boolean((f.data as { enabled: boolean } | null)?.enabled));
    setTally(tl.data as typeof tally);
    const row = cy.data as { name_en: string; name_cy: string; registered_number: string | null; website: string | null; description_en: string | null; description_cy: string | null; agreed_on: string | null } | null;
    setNameEn(row?.name_en ?? "");
    setNameCy(row?.name_cy ?? "");
    setNumber(row?.registered_number ?? "");
    setWebsite(row?.website ?? "");
    setAbout({ en: row?.description_en ?? "", cy: row?.description_cy ?? "" });
    setAgreedOn(row?.agreed_on ?? "");
    setSaved({ numbered: Boolean(row?.registered_number), agreed: Boolean(row?.agreed_on) });
  }, [supabase, year]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = async (error: unknown, msg: string) => {
    if (error) return feedback.fail(error);
    feedback.ok(msg);
    await load();
  };
  const field = "block text-sm font-medium";

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{c.charityTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{c.charityIntro}</p>
      {!charity && <Notice tone="info">{c.charityHidden} <Link href={href(locale, "admin/settings")} className="font-semibold underline">{c.charityHiddenLink}</Link></Notice>}
      {flag !== null && (
        <label className="mt-3 flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={flag} onChange={async (e) => {
            // Read before awaiting: React resets a controlled checkbox until the reload.
            const next = e.target.checked;
            const { error } = await supabase.from("feature_flags").update({ enabled: next }).eq("key", "charity.tally_public");
            await done(error, next ? c.tallyOn : c.tallyOff);
          }} />
          {c.tallyToggle}
        </label>
      )}
      {tally && (
        <p className="mt-2 text-sm text-slate-700">
          {format(c.adminTally, { year: tally.year, revenue: formatPence(tally.revenue_pence, locale), pledged: formatPence(tally.pledged_pence, locale), donated: formatPence(tally.donated_pence, locale) })}
        </p>
      )}

      <form className="mt-4 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await supabase.from("charity_years").upsert({
          year: Number(year), name_en: nameEn.trim(), name_cy: nameCy.trim(),
          registered_number: number.trim() || null, website: website.trim() || null,
          description_en: about.en.trim() || null, description_cy: about.cy.trim() || null, agreed_on: agreedOn || null,
        }, { onConflict: "year" });
        await done(error, c.charitySaved);
      }}>
        <label className={field}>{c.year}<input type="number" min={2024} max={2100} value={year} onChange={(e) => setYear(e.target.value)} className={inputClass} /></label>
        <label className={field}>{c.charityNameEn}<input value={nameEn} onChange={(e) => setNameEn(e.target.value)} maxLength={150} className={inputClass} /></label>
        <label className={field}>{c.charityNameCy}<input value={nameCy} onChange={(e) => setNameCy(e.target.value)} maxLength={150} className={inputClass} /></label>
        <label className={field}>{c.charityNumber}<input value={number} onChange={(e) => setNumber(e.target.value)} maxLength={20} className={inputClass} /></label>
        <label className={field}>{c.charityWebsite}<input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} maxLength={300} className={inputClass} /></label>
        <label className={field}>{t.donations.admin.agreedOn}<input type="date" max={today} value={agreedOn} onChange={(e) => setAgreedOn(e.target.value)} className={inputClass} /></label>
        <label className={field}>{t.donations.admin.descriptionEn}<textarea rows={3} value={about.en} onChange={(e) => setAbout({ ...about, en: e.target.value })} maxLength={1000} className={inputClass} /></label>
        <label className={field}>{t.donations.admin.descriptionCy}<textarea rows={3} value={about.cy} onChange={(e) => setAbout({ ...about, cy: e.target.value })} maxLength={1000} className={inputClass} /></label>
        <div className="self-end"><button type="submit" className={buttonPrimary} disabled={nameEn.trim().length < 2 || nameCy.trim().length < 2}>{c.saveCharity}</button></div>
      </form>

      {/^\d{4}$/.test(year) && <DonationsAdmin year={Number(year)} {...saved} />}

      <form className="mt-3 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4" onSubmit={async (e) => {
        e.preventDefault();
        const pence = poundsToPence(donation.amount);
        if (!pence) return;
        const { error } = await supabase.from("charity_donations").insert({ charity_year: Number(year), amount_pence: pence, paid_on: donation.date, reference: donation.reference.trim() });
        if (!error) setDonation({ amount: "", date: today, reference: "" });
        await done(error, c.donationRecorded);
      }}>
        <label className={field}>{c.amount}<input inputMode="decimal" value={donation.amount} onChange={(e) => setDonation({ ...donation, amount: e.target.value })} className={inputClass} /></label>
        <label className={field}>{c.date}<input type="date" max={today} value={donation.date} onChange={(e) => setDonation({ ...donation, date: e.target.value })} className={inputClass} /></label>
        <label className={field}>{c.reference}<input value={donation.reference} onChange={(e) => setDonation({ ...donation, reference: e.target.value })} maxLength={120} className={inputClass} /></label>
        <div className="self-end"><button type="submit" className={buttonSecondary} disabled={!poundsToPence(donation.amount) || donation.reference.trim().length < 3}>{c.recordDonation}</button></div>
      </form>

      <form className="mt-3 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4" onSubmit={async (e) => {
        e.preventDefault();
        const pence = poundsToPence(income.amount);
        if (!pence) return;
        const { error } = await supabase.from("offline_revenue").insert({ amount_pence: pence, received_on: income.date, description: income.description.trim() });
        if (!error) setIncome({ amount: "", date: today, description: "" });
        await done(error, c.revenueRecorded);
      }}>
        <label className={field}>{c.amount}<input inputMode="decimal" value={income.amount} onChange={(e) => setIncome({ ...income, amount: e.target.value })} className={inputClass} /></label>
        <label className={field}>{c.date}<input type="date" max={today} value={income.date} onChange={(e) => setIncome({ ...income, date: e.target.value })} className={inputClass} /></label>
        <label className={field}>{c.revenueDescription}<input value={income.description} onChange={(e) => setIncome({ ...income, description: e.target.value })} maxLength={200} className={inputClass} /></label>
        <div className="self-end"><button type="submit" className={buttonSecondary} disabled={!poundsToPence(income.amount) || income.description.trim().length < 3}>{c.recordRevenue}</button></div>
      </form>
      {feedback.node}
    </section>
  );
}
