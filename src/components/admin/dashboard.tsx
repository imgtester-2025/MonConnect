"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { adminPath, visibleSections, type AdminSection } from "@/lib/admin/access";
import { auditSection, auditVerb, latestChanges, type AdminCounts, type AuditEntry } from "@/lib/admin/dashboard";
import { format } from "@/lib/i18n";
import { href } from "@/lib/routes";

type Stat = [label: string, value: number | null | undefined];
type Change = AuditEntry;

const heading = "text-lg text-sea-900";
const textLink = "text-sm font-semibold text-teal-700 underline underline-offset-2 hover:text-sea-900";

export function AdminDashboard() {
  const { t, locale, counts, countsError, reloadCounts, isAdmin } = useAdmin();
  const a = t.admin.dashboard;
  const feedback = useFeedback(t);

  useEffect(() => {
    if (countsError) feedback.fail(countsError);
    else feedback.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countsError]);

  if (!counts) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  return (
    <div className="space-y-6">
      {feedback.node}
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <WaitingList />
        <section aria-labelledby="status-heading" className={card}>
          <h2 id="status-heading" className={heading}>{a.statusTitle}</h2>
          <dl className="mt-3 divide-y divide-slate-100">
            <div className="flex justify-between gap-3 py-2">
              <dt className="text-slate-600">{a.stage}</dt>
              <dd className="text-right font-semibold">{t.admin.launch.stages[counts.stage]}</dd>
            </div>
            <div className="flex justify-between gap-3 py-2">
              <dt className="text-slate-600">{a.maintenance}</dt>
              <dd className={counts.maintenance_mode ? "rounded-md bg-alert-100 px-2 font-semibold text-alert-700" : "font-semibold"}>{counts.maintenance_mode ? a.on : a.off}</dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">{format(a.generatedAt, { time: formatDate(counts.generated_at, locale) })}</p>
            <button type="button" className={buttonSecondary} onClick={() => void reloadCounts()}>{t.admin.common.refresh}</button>
          </div>
        </section>
      </div>
      <Glance counts={counts} />
      {isAdmin && <RecentChanges />}
    </div>
  );
}

function WaitingList() {
  const { t, locale, waiting } = useAdmin();
  const a = t.admin.dashboard;
  return (
    <section aria-labelledby="waiting-heading" className={`${card} xl:col-span-2`} data-admin-waiting>
      <h2 id="waiting-heading" className={heading}>{a.waitingTitle}</h2>
      {waiting.length === 0 ? (
        <p className="mt-3 text-slate-600">{a.waitingNone}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {waiting.map((w) => (
            <li key={w.key}>
              <Link href={href(locale, adminPath(w.section)) + (w.anchor ? `#${w.anchor}` : "")}
                className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 hover:bg-sea-50">
                <span className="min-w-9 rounded-md bg-sea-900 px-2 text-center font-bold tabular-nums leading-7 text-white">{w.count.toLocaleString("en-GB")}</span>
                <span className="font-semibold text-slate-800 group-hover:text-sea-900">{a.waiting[w.key]}</span>
                <span className="ml-auto hidden text-sm text-slate-500 sm:inline">{t.admin.nav[w.section]}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="ml-auto h-4 w-4 shrink-0 text-slate-400 sm:ml-0" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Glance({ counts }: { counts: AdminCounts }) {
  const { t, locale, roles } = useAdmin();
  const a = t.admin.dashboard;
  const visible = visibleSections(roles);
  const panels: { title: string; section?: AdminSection; stats: Stat[] }[] = [
    { title: t.admin.nav.members, section: "members", stats: [
      [a.membersTotal, counts.members_total], [a.membersNew, counts.members_new_7d], [a.membersRestricted, counts.members_restricted],
    ] },
    { title: t.admin.nav.interest, section: "interest", stats: [
      [a.interestTotal, counts.interest_total], [a.interestVerified, counts.interest_verified],
    ] },
    { title: a.marketplace, stats: [
      [a.listingsLive, counts.listings_live], [a.listingsAwaiting, counts.listings_awaiting], [a.exchangesConfirmed, counts.exchanges_confirmed],
    ] },
    { title: t.admin.nav.commercial, section: "commercial", stats: [
      [a.businessesPublished, counts.businesses_published], [a.organisations, counts.organisations_total],
      [a.campaignsLive, counts.campaigns_live], [a.subscriptionsPaid, counts.subscriptions_paid], [a.subscriptionsComplimentary, counts.subscriptions_complimentary],
    ] },
  ];
  return (
    <section aria-labelledby="glance-heading">
      <h2 id="glance-heading" className={heading}>{a.glanceTitle}</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        {panels.map(({ title, section, stats }) => {
          const known = stats.filter((s): s is [string, number] => s[1] != null);
          if (known.length === 0) return null;
          return (
            <div key={title} className={card}>
              <h3 className="text-sea-900">
                {section && visible.includes(section)
                  ? <Link className="underline decoration-slate-300 underline-offset-4 hover:decoration-current" href={href(locale, adminPath(section))}>{title}</Link>
                  : title}
              </h3>
              <dl className="mt-2 divide-y divide-slate-100">
                {known.map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-4 py-1.5">
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="text-lg font-bold tabular-nums text-sea-900">{value.toLocaleString("en-GB")}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The latest changes people made. Automatic imports are left to the audit log. */
function RecentChanges() {
  const { supabase, t, locale, counts } = useAdmin();
  const a = t.admin.dashboard;
  const [rows, setRows] = useState<Change[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const feedback = useFeedback(t);

  useEffect(() => {
    let current = true;
    void (async () => {
      const { data, error } = await supabase.from("audit_logs").select("id, actor_id, action, entity_type, reason, created_at")
        .not("actor_id", "is", null).order("id", { ascending: false }).limit(40);
      if (!current) return;
      if (error) return feedback.fail(error);
      feedback.clear();
      const ids = [...new Set((data as Change[]).map((r) => r.actor_id))];
      const { data: people } = ids.length ? await supabase.from("profiles").select("id, display_name").in("id", ids) : { data: [] };
      if (!current) return;
      setNames(Object.fromEntries((people ?? []).map((p) => [p.id, p.display_name])));
      setRows(latestChanges(data as Change[]));
    })();
    return () => { current = false; };
    // Reloads whenever the counts do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, counts]);

  return (
    <section aria-labelledby="changes-heading" className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="changes-heading" className={heading}>{a.activityTitle}</h2>
        <Link href={href(locale, adminPath("audit"))} className={textLink}>{a.activityAll}</Link>
      </div>
      {feedback.node}
      {rows?.length === 0 && <p className="mt-3 text-slate-600">{a.activityNone}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {rows?.map((r) => (
          <li key={r.id} className="grid gap-x-4 py-2 sm:grid-cols-[1fr_auto]">
            <p className="min-w-0">
              <span className="font-semibold">{t.admin.nav[auditSection(r.entity_type)]}</span>{" "}
              <span className="text-slate-600">{a[auditVerb(r.action)].toLocaleLowerCase(locale)}</span>
              {r.reason && <span className="block truncate text-sm text-slate-600">{r.reason}</span>}
            </p>
            <p className="text-sm text-slate-500 sm:text-right">
              {names[r.actor_id] ?? r.actor_id.slice(0, 8)}<span className="block">{formatDate(r.created_at, locale)}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
