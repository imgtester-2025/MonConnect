"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { format } from "@/lib/i18n";
import { href } from "@/lib/routes";

interface Counts {
  generated_at: string;
  environment: "demo" | "live";
  stage: "demo" | "private_beta" | "soft_launch" | "public_live";
  maintenance_mode: boolean;
  members_total: number;
  members_new_7d: number;
  members_restricted: number;
  organisations_total: number;
  reports_open: number;
  queue_pending: number;
  listings_live: number;
  listings_awaiting: number;
  exchanges_confirmed: number;
  businesses_published?: number;
  claims_pending?: number | null;
  campaigns_pending?: number | null;
  campaigns_live?: number | null;
  subscriptions_paid?: number | null;
  subscriptions_complimentary?: number | null;
  interest_total: number | null;
  interest_verified: number | null;
}

export function AdminDashboard() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.dashboard;
  const [counts, setCounts] = useState<Counts | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_dashboard");
    if (error) feedback.fail(error);
    else setCounts(data as Counts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!counts) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const tiles: [string, number | null][] = [
    [a.membersTotal, counts.members_total],
    [a.membersNew, counts.members_new_7d],
    [a.membersRestricted, counts.members_restricted],
    [a.organisations, counts.organisations_total],
    [a.reportsOpen, counts.reports_open],
    [a.queuePending, counts.queue_pending],
    [a.listingsLive, counts.listings_live],
    [a.listingsAwaiting, counts.listings_awaiting],
    [a.exchangesConfirmed, counts.exchanges_confirmed],
    [a.businessesPublished, counts.businesses_published ?? null],
    [a.claimsPending, counts.claims_pending ?? null],
    [a.campaignsPending, counts.campaigns_pending ?? null],
    [a.campaignsLive, counts.campaigns_live ?? null],
    [a.subscriptionsPaid, counts.subscriptions_paid ?? null],
    [a.subscriptionsComplimentary, counts.subscriptions_complimentary ?? null],
    [a.interestTotal, counts.interest_total],
    [a.interestVerified, counts.interest_verified],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-slate-700">{a.intro}</p>
        <button type="button" className={buttonSecondary} onClick={load}>{t.admin.common.refresh}</button>
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className={card}><dt className="text-sm text-slate-500">{a.stage}</dt><dd className="mt-1 text-lg font-semibold">{t.admin.launch.stages[counts.stage]}</dd></div>
        <div className={card}><dt className="text-sm text-slate-500">{a.maintenance}</dt><dd className="mt-1 text-lg font-semibold">{counts.maintenance_mode ? a.on : a.off}</dd></div>
      </dl>
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles
          .filter(([, value]) => value !== null)
          .map(([label, value]) => (
            <div key={label} className={card}>
              <dt className="text-sm text-slate-500">{label}</dt>
              <dd className="mt-1 text-3xl font-bold text-sea-900">{Number(value).toLocaleString(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB")}</dd>
              {label === a.campaignsPending && Number(value) > 0 && (
                <dd><Link href={`${href(locale, "admin/commercial")}#adverts`} className="text-sm font-semibold text-teal-700 underline">{t.adverts.admin.check}</Link></dd>
              )}
            </div>
          ))}
      </dl>
      <p className="text-xs text-slate-500">{format(a.generatedAt, { time: formatDate(counts.generated_at, locale) })}</p>
      {feedback.node}
    </div>
  );
}
