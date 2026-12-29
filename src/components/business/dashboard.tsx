"use client";

import { CardInterestPanel } from "@/components/pass/business-interest";
import { PassOffersPanel } from "@/components/pass/business-offers";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { CampaignsPanel } from "@/components/business/campaigns";
import { ContentPanel } from "@/components/business/content";
import { BusinessEditor, type OrgRow, orgColumns } from "@/components/business/editor";
import { EnquiriesPanel } from "@/components/business/enquiries";
import { JoinFromListing, JoinSteps } from "@/components/business/join-listing";
import { FoundingBanner } from "@/components/business/founding";
import { PlanPanel, type PlanInfo } from "@/components/business/plan";
import { RemoveBusiness } from "@/components/business/remove-business";
import { businessHref, DirectoryStatusBadge, manageHref } from "@/components/business/shared";
import { SignInPrompt, useMemberId } from "@/components/marketplace/shared";
import { entitlementsFromRows, type Entitlements, type Feature } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export type OrgRole = "owner" | "manager" | "editor";

export interface OrgContext {
  org: OrgRow;
  role: OrgRole;
  ent: Entitlements;
  plans: PlanInfo[];
  /** The lowest public plan that includes a feature, for "needs the … plan" notes. */
  planFor: (feature: Feature) => string;
  reload: () => Promise<void>;
  locale: Locale;
  t: Dictionary;
}

const tabs = ["details", "content", "plan", "enquiries", "adverts"] as const;
type Tab = (typeof tabs)[number];

export function BusinessDashboard({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const uid = useMemberId(supabase);
  const params = useSearchParams();
  const orgId = params.get("org");
  const b = t.business.dashboard;

  if (!supabase) return <Notice tone="info">{b.unavailable}</Notice>;
  if (uid === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  const listing = orgId === "new" ? params.get("listing") : null;
  if (uid === null && listing) return <JoinSteps slug={listing} locale={locale} t={t} />;
  if (uid === null) return <SignInPrompt locale={locale} text={b.signIn} />;
  if (listing) return <JoinFromListing slug={listing} uid={uid} locale={locale} t={t} />;
  if (orgId === "new") return <BusinessEditor locale={locale} t={t} />;
  if (orgId) return <ManageOrg orgId={orgId} uid={uid} locale={locale} t={t} />;
  return <OrgList uid={uid} locale={locale} t={t} removed={params.get("removed") === "1"} />;
}

function OrgList({ uid, locale, t, removed }: { uid: string; locale: Locale; t: Dictionary; removed: boolean }) {
  const supabase = getSupabase()!;
  const [rows, setRows] = useState<{ member_role: OrgRole; org: OrgRow }[] | null>(null);
  const b = t.business.dashboard;

  useEffect(() => {
    supabase.from("organisation_members").select(`member_role, org:organisations(${orgColumns})`).eq("user_id", uid)
      .then(({ data }) => setRows(((data ?? []) as unknown as { member_role: OrgRole; org: OrgRow | null }[])
        .filter((r): r is { member_role: OrgRole; org: OrgRow } => Boolean(r.org))));
  }, [supabase, uid]);

  return (
    <div className="space-y-4">
      {removed && <Notice tone="info">{t.business.removal.done}</Notice>}
      <p className="text-slate-700">{b.intro}</p>
      <FoundingBanner locale={locale} t={t} />
      <Link href={`${href(locale, "account/business")}?org=new`} className="inline-block rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700">
        {b.create}
      </Link>
      <p className="text-sm text-slate-600">
        {b.claimHint}{" "}
        <Link href={href(locale, "businesses")} className="font-semibold text-teal-700 underline">{t.business.directory.title}</Link>
      </p>
      {rows === null ? (
        <p className="text-slate-600">{t.admin.common.loading}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl bg-white p-5 shadow-sm">{b.none}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ org, member_role }) => (
            <li key={org.id}>
              <Link href={manageHref(locale, org.id)} className="block rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:shadow-md">
                <p className="font-semibold text-sea-900">{org.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <DirectoryStatusBadge t={t} status={org.directory_status} />
                  {b.role[member_role]}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ManageOrg({ orgId, uid, locale, t }: { orgId: string; uid: string; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab: Tab = (tabs as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "details";
  const [ctx, setCtx] = useState<Omit<OrgContext, "reload" | "locale" | "t" | "planFor"> | null | undefined>(undefined);
  const b = t.business.dashboard;

  const load = useCallback(async () => {
    const [org, member, ent, plans] = await Promise.all([
      supabase.from("organisations").select(orgColumns).eq("id", orgId).maybeSingle(),
      supabase.from("organisation_members").select("member_role").eq("organisation_id", orgId).eq("user_id", uid).maybeSingle(),
      supabase.rpc("organisation_entitlements", { p_org: orgId }),
      supabase.from("subscription_plans")
        .select("code, kind, name_en, name_cy, description_en, description_cy, rank, entitlements:plan_entitlements(feature, limit_value), prices:plan_prices(id, billing_interval, amount_pence, trial_days, stripe_price_id, active)")
        .order("rank"),
    ]);
    if (!org.data || !member.data) return setCtx(null);
    setCtx({
      org: org.data as unknown as OrgRow,
      role: (member.data as { member_role: OrgRole }).member_role,
      ent: entitlementsFromRows(ent.data as { feature: string; limit_value: number | null }[]),
      plans: (plans.data ?? []) as unknown as PlanInfo[],
    });
  }, [supabase, orgId, uid]);

  useEffect(() => {
    void load();
  }, [load]);

  if (ctx === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  if (ctx === null) return <Notice tone="error">{b.notFound}</Notice>;

  const planFor = (feature: Feature) => {
    const plan = ctx.plans.find((p) => p.kind === "directory" && p.entitlements.some((e) => e.feature === feature));
    return plan ? (locale === "cy" ? plan.name_cy : plan.name_en) : "";
  };
  const full: OrgContext = { ...ctx, planFor, reload: load, locale, t };

  return (
    <div className="space-y-4">
      <Link href={href(locale, "account/business")} className="text-sm font-semibold text-teal-700 underline">← {b.back}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-bold text-sea-900">{ctx.org.name}</h2>
        <DirectoryStatusBadge t={t} status={ctx.org.directory_status} />
        <Link href={businessHref(locale, ctx.org.slug)} className="text-sm font-semibold text-teal-700 underline">{b.viewPage}</Link>
      </div>
      <nav aria-label={ctx.org.name} className="border-b border-slate-200">
        <ul className="-mb-px flex flex-wrap gap-1">
          {tabs.map((s) => (
            <li key={s}>
              <button
                type="button"
                aria-current={s === tab ? "page" : undefined}
                onClick={() => router.replace(`${pathname}?org=${encodeURIComponent(orgId)}&tab=${s}`, { scroll: false })}
                className="block border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-600 hover:text-sea-900 aria-[current=page]:border-teal-600 aria-[current=page]:text-sea-900"
              >
                {b.tabs[s]}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {ctx.org.moderation_note && ctx.org.directory_status !== "published" && (
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {format(t.business.editor.moderationNote, { note: ctx.org.moderation_note })}
        </p>
      )}
      {tab === "details" && (
        <>
          <CardInterestPanel ctx={full} />
          <BusinessEditor locale={locale} t={t} ctx={full} />
          {ctx.role === "owner" && (
            <section className="space-y-3 rounded-xl bg-white p-5 shadow-sm" data-remove-business>
              <h3 className="font-semibold text-sea-900">{t.business.removal.title}</h3>
              <RemoveBusiness supabase={supabase} business={ctx.org} locale={locale} t={t}
                onRemoved={() => router.replace(`${href(locale, "account/business")}?removed=1`)} />
            </section>
          )}
        </>
      )}
      {tab === "content" && (
        <>
          <ContentPanel ctx={full} />
          <PassOffersPanel ctx={full} />
        </>
      )}
      {tab === "plan" && <PlanPanel ctx={full} />}
      {tab === "enquiries" && <EnquiriesPanel ctx={full} />}
      {tab === "adverts" && <CampaignsPanel ctx={full} />}
    </div>
  );
}
