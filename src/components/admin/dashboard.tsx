"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { ToolLink } from "@/components/admin/tool-link";
import { card, formatDate, useFeedback } from "@/components/admin/ui";
import { visibleSections, type AdminSection } from "@/lib/admin/access";
import { auditSection, auditVerb, latestChanges, type AdminCounts, type AuditEntry } from "@/lib/admin/dashboard";
import { format } from "@/lib/i18n";
import type { VisitorStatistics } from "@/lib/visits";

type Stat = [label: string, value: number | null | undefined];
type Change = AuditEntry;

const heading = "text-lg text-sea-900";
const textLink = "text-sm font-semibold text-teal-700 underline underline-offset-2 hover:text-sea-900";

/** What needs doing first, then who's on the site, then the numbers and what changed. */
export function AdminDashboard() {
  const { t, counts, countsError, isAdmin, isMainAdmin } = useAdmin();
  const feedback = useFeedback(t);

  useEffect(() => {
    if (countsError) feedback.fail(countsError);
    else feedback.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countsError]);

  if (!counts) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  return (
    <div className="flex flex-col gap-5">
      {feedback.node}
      <Status counts={counts} />
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <WaitingList wide={!isMainAdmin} />
        {isMainAdmin && <VisitorsNow />}
      </div>
      <Numbers counts={counts} />
      {isAdmin && <RecentChanges />}
    </div>
  );
}

/** One line: is the site live, is it open, and how fresh are these numbers. Last on a phone, unless the site is closed for maintenance. */
function Status({ counts }: { counts: AdminCounts }) {
  const { t, locale, reloadCounts, isAdmin } = useAdmin();
  const a = t.admin.dashboard;
  const [busy, setBusy] = useState(false);
  const stage = t.admin.launch.stages[counts.stage];
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600 ${counts.maintenance_mode ? "" : "max-sm:order-last"}`}>
      <p>
        {a.stage}:{" "}
        {isAdmin ? <ToolLink to="launch" tool="live" className="font-semibold text-sea-900 underline decoration-slate-400 underline-offset-2">{stage}</ToolLink> : <strong className="text-sea-900">{stage}</strong>}
      </p>
      <p className={counts.maintenance_mode ? "rounded-md bg-alert-100 px-2 font-semibold text-alert-700" : ""}>{a.maintenance}: <strong>{counts.maintenance_mode ? a.on : a.off}</strong></p>
      <p className="sm:ml-auto">{format(a.generatedAt, { time: formatDate(counts.generated_at, locale) })}</p>
      <button type="button" disabled={busy} className="min-h-11 font-semibold text-teal-700 underline underline-offset-2 disabled:opacity-50 sm:min-h-0"
        onClick={async () => { setBusy(true); await reloadCounts(); setBusy(false); }}>{t.admin.common.refresh}</button>
    </div>
  );
}

function WaitingList({ wide }: { wide: boolean }) {
  const { t, waiting } = useAdmin();
  const a = t.admin.dashboard;
  return (
    <section aria-labelledby="waiting-heading" className={`${card} ${wide ? "xl:col-span-3" : "xl:col-span-2"}`} data-admin-waiting>
      <h2 id="waiting-heading" className={heading}>{a.waitingTitle}</h2>
      {waiting.length === 0 ? (
        <p className="mt-2 text-slate-600">{a.waitingNone}</p>
      ) : (
        <ul className="mt-1 divide-y divide-slate-200">
          {waiting.map((w) => (
            <li key={w.key}>
              <ToolLink to={w.section} tool={w.tool} className="-mx-2 flex min-h-12 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-sea-100">
                <span className="min-w-9 rounded-md bg-coral-500 px-2 text-center font-bold tabular-nums leading-7 text-sea-950">{w.count.toLocaleString("en-GB")}</span>
                <span className="min-w-0 font-semibold leading-tight text-sea-900">
                  {a.waiting[w.key]}
                  <span className="block text-sm font-normal text-slate-600">{t.admin.nav[w.section]}</span>
                </span>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="ml-auto h-4 w-4 shrink-0 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
              </ToolLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const VISITORS_REFRESH_MS = 60_000;

/** Visits in brief. Shown to the main administrator only; the database refuses anyone else. */
function VisitorsNow() {
  const { supabase, t, counts } = useAdmin();
  const v = t.visitors;
  const [stats, setStats] = useState<VisitorStatistics | null>(null);
  const feedback = useFeedback(t);

  useEffect(() => {
    let current = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await supabase.rpc("admin_visitor_statistics", { p_days: 1 });
      if (!current) return;
      if (error) return feedback.fail(error);
      feedback.clear();
      setStats(data as VisitorStatistics);
    };
    void load();
    const timer = window.setInterval(() => void load(), VISITORS_REFRESH_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
    // Reloads whenever the counts do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, counts]);

  const number = (n: number) => n.toLocaleString("en-GB");
  return (
    <section aria-labelledby="visitors-heading" className={card} data-admin-visitors-brief>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="visitors-heading" className={heading}>{t.admin.nav.visitors}</h2>
        <ToolLink to="visitors" className={textLink}>{t.admin.dashboard.visitorsMore}</ToolLink>
      </div>
      {feedback.node}
      {stats ? (
        <dl className="mt-2">
          <div className="flex items-center justify-between gap-3 rounded-md bg-teal-100 px-3 py-2">
            <dt className="font-semibold text-sea-900">{v.now}</dt>
            <dd className="text-2xl font-bold tabular-nums leading-none text-sea-900">{number(stats.now)}</dd>
          </div>
          <div className="mt-1 grid grid-cols-3 divide-x divide-slate-200">
            {(["today", "yesterday", "week"] as const).map((key) => (
              <div key={key} className="flex flex-col-reverse justify-end px-3 pt-2 first:pl-3">
                <dt className="text-sm leading-tight text-slate-600">{v.periods[key]}</dt>
                <dd className="text-xl font-bold tabular-nums text-sea-900">{number(stats.periods[key].visits)}</dd>
              </div>
            ))}
          </div>
        </dl>
      ) : !feedback.node && <p className="mt-2 text-slate-600">{t.admin.common.loading}</p>}
    </section>
  );
}

function Numbers({ counts }: { counts: AdminCounts }) {
  const { t, roles } = useAdmin();
  const a = t.admin.dashboard;
  const visible = visibleSections(roles);
  const groups: { title: string; section?: AdminSection; stats: Stat[] }[] = [
    { title: t.admin.nav.members, section: "members", stats: [
      [a.membersTotal, counts.members_total], [a.membersNew, counts.members_new_7d], [a.membersRestricted, counts.members_restricted],
    ] },
    { title: t.admin.nav.commercial, section: "commercial", stats: [
      [a.businessesPublished, counts.businesses_published], [a.organisations, counts.organisations_total],
      [a.campaignsLive, counts.campaigns_live], [a.subscriptionsPaid, counts.subscriptions_paid], [a.subscriptionsComplimentary, counts.subscriptions_complimentary],
    ] },
    { title: a.marketplace, stats: [
      [a.listingsLive, counts.listings_live], [a.listingsAwaiting, counts.listings_awaiting], [a.exchangesConfirmed, counts.exchanges_confirmed],
    ] },
    { title: t.admin.nav.interest, section: "interest", stats: [
      [a.interestTotal, counts.interest_total], [a.interestVerified, counts.interest_verified],
    ] },
  ];
  return (
    <section aria-labelledby="numbers-heading" className={card}>
      <h2 id="numbers-heading" className={heading}>{a.glanceTitle}</h2>
      <div className="mt-2 grid gap-x-8 gap-y-4 sm:grid-cols-2 2xl:grid-cols-4">
        {groups.map(({ title, section, stats }) => {
          const known = stats.filter((s): s is [string, number] => s[1] != null);
          if (known.length === 0) return null;
          return (
            <div key={title}>
              <h3 className="border-b-2 border-sea-900 pb-1 font-sans text-sm font-bold tracking-normal text-sea-900">
                {section && visible.includes(section)
                  ? <ToolLink to={section} className="underline decoration-slate-400 underline-offset-2">{title}</ToolLink>
                  : title}
              </h3>
              <dl className="divide-y divide-slate-200">
                {known.map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-4 py-1">
                    <dt className="text-sm text-slate-700">{label}</dt>
                    <dd className={`font-bold tabular-nums ${value === 0 ? "text-slate-500" : "text-sea-900"}`}>{value.toLocaleString("en-GB")}</dd>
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
        <ToolLink to="audit" className={textLink}>{a.activityAll}</ToolLink>
      </div>
      {feedback.node}
      {rows?.length === 0 && <p className="mt-3 text-slate-600">{a.activityNone}</p>}
      <ul className="mt-1 divide-y divide-slate-200">
        {rows?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 text-sm">
            <p className="min-w-0 max-w-full">
              <span className="font-semibold">{t.admin.nav[auditSection(r.entity_type)]}</span>{" "}
              <span className="text-slate-600">{a[auditVerb(r.action)].toLocaleLowerCase(locale)}</span>
              {r.reason && <span className="block truncate text-slate-600">{r.reason}</span>}
            </p>
            <p className="text-slate-600">{names[r.actor_id] ?? r.actor_id.slice(0, 8)}, {formatDate(r.created_at, locale)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
