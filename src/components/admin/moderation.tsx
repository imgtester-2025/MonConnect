"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import Link from "next/link";
import { isValidReason } from "@/lib/admin/access";
import { inputClass } from "@/components/auth/field";
import { imageUrl } from "@/components/marketplace/shared";
import { format, type Locale } from "@/lib/i18n";
import { closesText, payText, type JobDetail } from "@/lib/jobs";
import { reasonText, strikeCategories } from "@/lib/moderation";
import { href } from "@/lib/routes";
import { byLabel } from "@/lib/sort";

type ReportReason = "spam" | "scam" | "offensive" | "prohibited_item" | "misleading" | "safety" | "other";
type ReportStatus = "open" | "in_review" | "actioned" | "dismissed";

interface ReportRow {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  assigned_to: string | null;
  resolution_note: string | null;
  created_at: string;
  target_profile: { display_name: string } | null;
  target_org: { name: string } | null;
  target_listing: { id: string; title: string; status: string } | null;
  target_message: { body: string } | null;
  target_review: { id: string; rating: number; title: string | null; body: string | null; status: string } | null;
  target_job: { id: string; title: string; moderation: string } | null;
}

interface QueueRow {
  id: string;
  content_kind: string;
  reasons: string[];
  bot_note: string | null;
  submitted_by: string | null;
  created_at: string;
  organisation: { name: string; slug: string; summary: string | null } | null;
  listing: { id: string; title: string; description: string; kind: string; images: { storage_path: string; alt_text: string | null; position: number }[] } | null;
  event: { id: string; title_en: string | null; title_cy: string | null; summary_en: string | null; description: string | null; starts_at: string; source_name: string | null } | null;
  update: { id: string; title_en: string | null; title_cy: string | null; summary_en: string | null; summary_cy: string | null; link_url: string | null; source_name: string | null } | null;
  review: { id: string; target: string; rating: number; title: string | null; body: string | null } | null;
  job: JobRow | null;
}

type JobRow = Pick<JobDetail, "id" | "title" | "employer" | "description" | "pay_min" | "pay_max" | "pay_period" | "pay_note" | "location_text" | "apply_url" | "apply_email" | "apply_phone" | "closes_on">;

export function AdminModeration() {
  return (
    <AdminTools section="moderation" panels={{ reports: <Reports />, queue: <Queue /> }} />
  );
}

function Reports() {
  const { supabase, t, locale } = useAdmin();
  const mo = t.admin.moderation;
  const [showResolved, setShowResolved] = useState(false);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    let q = supabase
      .from("reports")
      .select(
        "id, reason, details, status, assigned_to, resolution_note, created_at, target_profile:profiles!reports_target_profile_id_fkey(display_name), target_org:organisations!reports_target_organisation_id_fkey(name), " +
        "target_listing:marketplace_listings!reports_target_listing_id_fkey(id, title, status), target_message:messages!reports_target_message_id_fkey(body), " +
        "target_review:reviews!reports_target_review_id_fkey(id, rating, title, body, status), target_job:jobs!reports_target_job_id_fkey(id, title, moderation)",
      )
      .order("created_at", { ascending: true })
      .limit(100);
    q = showResolved ? q.in("status", ["actioned", "dismissed"]) : q.in("status", ["open", "in_review"]);
    const { data, error } = await q;
    if (error) return feedback.fail(error);
    setRows(data as unknown as ReportRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, showResolved]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="reports-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="reports-heading" className="text-lg font-bold text-sea-900">{mo.reportsTitle}</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
          {mo.showResolved}
        </label>
      </div>
      {feedback.node}
      {rows && rows.length === 0 && <p className="mt-3 text-slate-600">{mo.noReports}</p>}
      <ul className="mt-3 space-y-3">
        {rows?.map((r) => (
          <ReportCard key={r.id} report={r} locale={locale} onChanged={load} />
        ))}
      </ul>
    </section>
  );
}

function ReportCard({ report, locale, onChanged }: { report: ReportRow; locale: string; onChanged: () => void }) {
  const { supabase, t } = useAdmin();
  const mo = t.admin.moderation;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const target = report.target_profile?.display_name ?? report.target_org?.name ??
    (report.target_listing ? `${mo.listing}: ${report.target_listing.title}` : report.target_message ? mo.message
      : report.target_review ? `${mo.review}: ${report.target_review.rating}/5` : report.target_job ? `${mo.job}: ${report.target_job.title}` : "—");
  const open = report.status === "open" || report.status === "in_review";

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) return feedback.fail(error);
    onChanged();
  }

  return (
    <li className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{target}</p>
        <p className="text-xs text-slate-500">{mo.reported} {formatDate(report.created_at, locale)}</p>
      </div>
      <p className="mt-1 text-sm">
        <span className="font-medium">{mo.reason}:</span> {mo.reasons[report.reason]} ·{" "}
        <span className="font-medium">{mo.statusLabel}:</span> {mo.reportStatuses[report.status]}
      </p>
      {report.target_message && (
        <blockquote className="mt-2 whitespace-pre-wrap border-l-4 border-alert-700 bg-slate-50 p-2 text-sm">{report.target_message.body}</blockquote>
      )}
      {report.target_review && (
        <blockquote className="mt-2 whitespace-pre-wrap border-l-4 border-alert-700 bg-slate-50 p-2 text-sm">
          {[report.target_review.title, report.target_review.body].filter(Boolean).join("\n")}
        </blockquote>
      )}
      {report.target_listing && (
        <Link href={`${href(locale as Locale, "listing")}?id=${report.target_listing.id}`} className="mt-1 inline-block text-sm font-semibold text-teal-700 underline">
          {mo.viewListing}
        </Link>
      )}
      {report.target_job && <Link href={`${href(locale as Locale, "job")}?id=${report.target_job.id}`} className="mt-1 inline-block text-sm font-semibold text-teal-700 underline">{mo.viewJob}</Link>}
      {report.details && <p className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{report.details}</p>}
      {report.resolution_note && <p className="mt-2 text-sm text-slate-600">{report.resolution_note}</p>}
      {open && (
        <div className="mt-3 space-y-2">
          {report.status === "open" && (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => run("moderation_claim_report", { p_report: report.id })}>
              {mo.claim}
            </button>
          )}
          <ReasonField t={t} id={`note-${report.id}`} value={note} onChange={setNote} />
          <div className="flex gap-2">
            <button type="button" className={buttonPrimary} disabled={busy || !isValidReason(note)}
              onClick={() => run("moderation_resolve_report", { p_report: report.id, p_outcome: "actioned", p_note: note })}>
              {mo.action}
            </button>
            <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)}
              onClick={() => run("moderation_resolve_report", { p_report: report.id, p_outcome: "dismissed", p_note: note })}>
              {mo.dismiss}
            </button>
            {report.target_listing && report.target_listing.status !== "removed" && (
              <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)}
                onClick={() => run("moderation_remove_listing", { p_listing: report.target_listing!.id, p_reason: note })}>
                {mo.removeListing}
              </button>
            )}
            {report.target_job && report.target_job.moderation !== "removed" && (
              <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)}
                onClick={() => run("moderation_set_job", { p_id: report.target_job!.id, p_remove: true, p_reason: note })}>
                {mo.removeJob}
              </button>
            )}
            {report.target_review && report.target_review.status !== "removed" && (
              <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)}
                onClick={() => run("moderation_set_review", { p_review: report.target_review!.id, p_remove: true, p_reason: note })}>
                {mo.removeReview}
              </button>
            )}
          </div>
        </div>
      )}
      {feedback.node}
    </li>
  );
}

function Queue() {
  const { supabase, t, locale } = useAdmin();
  const mo = t.admin.moderation;
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("moderation_queue")
      .select("id, content_kind, reasons, bot_note, submitted_by, created_at, organisation:organisations(name, slug, summary), listing:marketplace_listings(id, title, description, kind, images:listing_images(storage_path, alt_text, position)), " +
        "event:events(id, title_en, title_cy, summary_en, description, starts_at, source_name), " +
        "update:community_updates(id, title_en, title_cy, summary_en, summary_cy, link_url, source_name), " +
        "review:reviews(id, target, rating, title, body), " +
        "job:jobs(id, title, employer, description, pay_min, pay_max, pay_period, pay_note, location_text, apply_url, apply_email, apply_phone, closes_on)")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) return feedback.fail(error);
    setRows(data as unknown as QueueRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="queue-heading">
      <h2 id="queue-heading" className="text-lg font-bold text-sea-900">{mo.queueTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{mo.flagNotice}</p>
      {feedback.node}
      {rows && rows.length === 0 && <p className="mt-3 text-slate-600">{mo.noQueue}</p>}
      <ul className="mt-3 space-y-3">
        {rows?.map((item) => <QueueCard key={item.id} item={item} locale={locale} onChanged={load} onStrike={(text) => { feedback.ok(text); void load(); }} />)}
      </ul>
    </section>
  );
}

function QueueCard({ item, locale, onChanged, onStrike }: { item: QueueRow; locale: Locale; onChanged: () => void; onStrike: (text: string) => void }) {
  const { supabase, t, isAdmin } = useAdmin();
  const mo = t.admin.moderation;
  const q = t.moderation.queue;
  const [note, setNote] = useState("");
  const [rule, setRule] = useState(() => strikeCategories.find((c) => item.reasons.some((r) => r.endsWith(`:${c}`))) ?? "");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function rejectWithStrike() {
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_reject_with_strike", { p_item: item.id, p_category: rule, p_note: note });
    setBusy(false);
    if (error) return feedback.fail(error);
    onStrike(data ? q.strikeGiven : q.strikeNotGiven);
  }

  async function decide(decision: "approved" | "rejected" | "changes_requested") {
    setBusy(true);
    const { error } = await supabase.rpc("moderation_decide", { p_item: item.id, p_decision: decision, p_note: note || null });
    setBusy(false);
    if (error) return feedback.fail(error);
    onChanged();
  }

  return (
    <li className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{item.organisation?.name ?? (item.listing ? `${mo.listing}: ${item.listing.title}`
          : item.event ? `${mo.event}: ${item.event.title_en ?? item.event.title_cy}`
          : item.update ? `${mo.update}: ${item.update.title_en ?? item.update.title_cy}`
          : item.review ? `${mo.review}: ${item.review.rating}/5` : item.job ? `${mo.job}: ${item.job.title}` : item.content_kind)}</p>
        <p className="text-xs text-slate-500">{mo.submitted} {formatDate(item.created_at, locale)}</p>
      </div>
      {item.organisation && (
        <>
          {item.organisation.summary && <p className="mt-2 rounded bg-slate-50 p-2 text-sm">{item.organisation.summary}</p>}
          <Link href={`${href(locale as Locale, "business")}?slug=${encodeURIComponent(item.organisation.slug)}`} className="mt-1 inline-block text-sm font-semibold text-teal-700 underline">
            {mo.viewBusiness}
          </Link>
        </>
      )}
      {item.listing && (
        <>
          <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{item.listing.description}</p>
          {item.listing.images.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {[...item.listing.images].sort((x, y) => x.position - y.position).map((image, i) => (
                <li key={image.storage_path}>
                  <a href={imageUrl(supabase, image.storage_path)} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- member photo from storage */}
                    <img src={imageUrl(supabase, image.storage_path)} alt={image.alt_text || format(q.photo, { number: i + 1 })} className="h-28 w-28 rounded object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Link href={`${href(locale as Locale, "listing")}?id=${item.listing.id}`} className="mt-1 inline-block text-sm font-semibold text-teal-700 underline">{mo.viewListing}</Link>
        </>
      )}
      {item.event && (
        <div className="mt-2 space-y-1 rounded bg-slate-50 p-2 text-sm">
          <p>{formatDate(item.event.starts_at, locale)}{item.event.source_name && <> · {item.event.source_name}</>}</p>
          {(item.event.summary_en || item.event.description) && <p className="line-clamp-4 whitespace-pre-wrap">{item.event.summary_en ?? item.event.description}</p>}
          <Link href={`${href(locale as Locale, "event")}?id=${item.event.id}`} className="font-semibold text-teal-700 underline">{mo.viewEvent}</Link>
        </div>
      )}
      {item.update && (
        <div className="mt-2 space-y-1 rounded bg-slate-50 p-2 text-sm">
          {item.update.source_name && <p className="font-medium">{item.update.source_name}</p>}
          {(item.update.summary_en || item.update.summary_cy) && <p>{item.update.summary_en ?? item.update.summary_cy}</p>}
          {item.update.link_url && <a href={item.update.link_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">{mo.readItem}</a>}
        </div>
      )}
      {item.review && (
        <div className="mt-2 rounded bg-slate-50 p-2 text-sm">
          {item.review.title && <p className="font-medium">{item.review.title}</p>}
          {item.review.body && <p className="line-clamp-6 whitespace-pre-wrap">{item.review.body}</p>}
        </div>
      )}
      {item.job && (
        <div className="mt-2 space-y-1 rounded bg-slate-50 p-2 text-sm [overflow-wrap:anywhere]">
          <p className="font-medium">{[item.job.employer, item.job.location_text].filter(Boolean).join(" · ")}</p>
          <p>{[payText(item.job, t), item.job.pay_note, closesText(item.job.closes_on, t, locale as Locale)].filter(Boolean).join(" · ")}</p>
          <p className="max-h-48 overflow-y-auto whitespace-pre-wrap">{item.job.description}</p>
          <p>{t.jobs.page.apply}: {[item.job.apply_url, item.job.apply_email, item.job.apply_phone].filter(Boolean).join(" · ")}</p>
          <Link href={`${href(locale as Locale, "job")}?id=${item.job.id}`} className="font-semibold text-teal-700 underline">{mo.viewJob}</Link>
        </div>
      )}
      <p className="mt-1 text-sm"><span className="font-medium">{mo.flags}:</span> {item.reasons.map((r) => reasonText(t, r)).join(", ") || "—"}</p>
      {item.bot_note && <p className="mt-1 text-sm">{format(q.note, { note: item.bot_note })}</p>}
      <div className="mt-3 space-y-2">
        <ReasonField t={t} id={`q-${item.id}`} value={note} onChange={setNote} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonPrimary} disabled={busy} onClick={() => decide("approved")}>{mo.approve}</button>
          <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)} onClick={() => decide("changes_requested")}>{mo.requestChanges}</button>
          <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)} onClick={() => decide("rejected")}>{mo.reject}</button>
        </div>
        {isAdmin && item.submitted_by && (item.listing || item.event || item.review) && (
          <div className="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-2">
            <label className="min-w-0 flex-1 text-sm font-medium">
              {q.strikeFor}
              <select value={rule} onChange={(e) => setRule(e.target.value)} className={inputClass}>
                <option value="">—</option>
                {byLabel(strikeCategories, (c) => t.moderation.categories[c], locale).map((c) => <option key={c} value={c}>{t.moderation.categories[c]}</option>)}
              </select>
            </label>
            <button type="button" className={buttonSecondary} disabled={busy || !rule || !isValidReason(note)} onClick={() => void rejectWithStrike()}>{q.strike}</button>
          </div>
        )}
      </div>
      {feedback.node}
    </li>
  );
}
