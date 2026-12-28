"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { BlockedPost } from "@/components/marketplace/check-result";
import { DemoBadge, formatDay } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import {
  cleanScores, criterionLabel, distributionShares, starShape,
  type Criterion, type MyReview, type ReviewItem, type ReviewSummary, type ReviewTarget,
} from "@/lib/reviews";
import type { BotCategory } from "@/lib/moderation";
import { href } from "@/lib/routes";
import { byLabel } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const pageSize = 10;
const box = "rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6";
const button = "rounded-md bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50";
const quiet = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-sea-900 hover:bg-slate-50";

/** Stars for an average; nothing at all when there are no reviews (never "0 stars"). */
export function Stars({ value, t, size = "text-lg" }: { value: number | null; t: Dictionary; size?: string }) {
  const shape = starShape(value);
  if (!shape) return null;
  return (
    <span role="img" aria-label={format(t.reviews.starsLabel, { stars: String(value) })} className={`${size} leading-none text-amber-600`}>
      {shape.map((s, i) => <span key={i} aria-hidden="true">{s === "full" ? "★" : s === "half" ? "⯪" : "☆"}</span>)}
    </span>
  );
}

/** Compact "★★★★☆ 4.2 (18)" line for cards and profiles, or "No reviews yet". */
export function RatingLine({ summary, t, locale, member = false }: { summary: ReviewSummary | null; t: Dictionary; locale: Locale; member?: boolean }) {
  if (!summary) return null;
  if (!summary.count) return <span className="text-sm text-slate-600">{member ? t.reviews.noReviewsMember : t.reviews.noReviews}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-sm">
      <Stars value={summary.average} t={t} size="text-base" />
      <span className="font-semibold text-sea-900">{Number(summary.average).toLocaleString(locale === "cy" ? "cy-GB" : "en-GB")}</span>
      <span className="text-slate-600">({summary.count === 1 ? t.reviews.countOne : format(t.reviews.count, { count: summary.count })})</span>
    </span>
  );
}

/** The full reviews block: summary, the signed-in member's form, and the list. */
export function Reviews({ target, id, locale, t, member = false }: { target: ReviewTarget; id: string; locale: Locale; t: Dictionary; member?: boolean }) {
  const supabase = getSupabase();
  const r = t.reviews;
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [canRespond, setCanRespond] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [tick, setTick] = useState(0);

  const loadList = useCallback(async (offset: number) => {
    if (!supabase) return;
    const { data } = await supabase.rpc("reviews_list", { p_target: target, p_id: id, p_limit: pageSize + 1, p_offset: offset });
    const rows = (data ?? []) as ReviewItem[];
    setMore(rows.length > pageSize);
    setItems((prev) => (offset ? [...(prev ?? []), ...rows.slice(0, pageSize)] : rows.slice(0, pageSize)));
  }, [supabase, target, id]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("review_summary", { p_target: target, p_id: id }).then(({ data }) => setSummary(data as ReviewSummary));
    void supabase.from("review_criteria").select("criteria_set, key, label_en, label_cy, sort").eq("active", true).order("sort")
      .then(({ data }) => setCriteria((data ?? []) as Criterion[]));
    void supabase.rpc("review_can_respond", { p_target: target, p_id: id }).then(({ data }) => setCanRespond(!!data));
    void supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    void loadList(0);
  }, [supabase, target, id, tick, loadList]);

  if (!supabase) return null;
  const labels = new Map(criteria.map((c) => [c.key, criterionLabel(c, locale)]));
  return (
    <section className={box} aria-labelledby={`reviews-${id}`} data-reviews={target}>
      <h2 id={`reviews-${id}`} className="text-xl font-bold text-sea-900">{r.title}</h2>
      {summary && (
        summary.count === 0 ? <p className="mt-2 text-slate-700" data-review-summary="none">{member ? r.noReviewsMember : r.noReviews}</p> : (
          <div className="mt-3 grid gap-4 sm:grid-cols-[auto_1fr]" data-review-summary={summary.count}>
            <div>
              <p className="text-4xl font-bold text-sea-900">{Number(summary.average).toLocaleString(locale === "cy" ? "cy-GB" : "en-GB")}</p>
              <Stars value={summary.average} t={t} />
              <p className="text-sm text-slate-600">{summary.count === 1 ? r.countOne : format(r.count, { count: summary.count })}</p>
            </div>
            <div>
              <p className="sr-only">{r.distribution}</p>
              <ul className="space-y-1">
                {distributionShares(summary).map((d) => (
                  <li key={d.stars} className="grid grid-cols-[4rem_1fr_2rem] items-center gap-2 text-sm">
                    <span>{format(r.starRow, { stars: d.stars })}</span>
                    <span className="h-2 rounded bg-slate-100"><span className="block h-2 rounded bg-amber-500" style={{ width: `${d.share}%` }} /></span>
                    <span className="text-right tabular-nums text-slate-600">{d.count}</span>
                  </li>
                ))}
              </ul>
              {Object.keys(summary.criteria).length > 0 && (
                <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {Object.entries(summary.criteria).map(([k, v]) => (
                    <div key={k}><dt className="inline text-slate-600">{labels.get(k) ?? k}: </dt><dd className="inline font-semibold">{v}</dd></div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        )
      )}
      {!member && <ReviewForm target={target} id={id} locale={locale} t={t} criteria={criteria} signedIn={signedIn} onSaved={() => setTick((n) => n + 1)} />}
      {items && items.length > 0 && (
        <ul className="mt-5 divide-y divide-slate-100">
          {items.map((it) => (
            <ReviewRow key={it.id} item={it} t={t} locale={locale} labels={labels} canRespond={canRespond} signedIn={signedIn}
              target={target} onChanged={() => setTick((n) => n + 1)} />
          ))}
        </ul>
      )}
      {more && items && <button type="button" className={`${quiet} mt-3`} onClick={() => void loadList(items.length)}>{r.showMore}</button>}
      <p className="mt-4 text-xs text-slate-500">{r.honesty}</p>
    </section>
  );
}

function ReviewRow({ item, t, locale, labels, canRespond, signedIn, target, onChanged }: {
  item: ReviewItem; t: Dictionary; locale: Locale; labels: Map<string, string>; canRespond: boolean; signedIn: boolean;
  target: ReviewTarget; onChanged: () => void;
}) {
  const supabase = getSupabase()!;
  const r = t.reviews;
  const [mode, setMode] = useState<"none" | "respond" | "report">("none");
  const [text, setText] = useState(item.response?.body ?? "");
  const [reason, setReason] = useState<keyof typeof r.reportReasons>("misleading");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function respond() {
    const { error } = await supabase.rpc("review_respond", { p_review: item.id, p_body: text });
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: r.responseSaved });
    if (!error) { setMode("none"); onChanged(); }
  }
  async function report() {
    const { error } = await supabase.rpc("review_report", { p_review: item.id, p_reason: reason, p_details: text || null });
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: r.reported });
    if (!error) setMode("none");
  }

  return (
    <li className="py-4" data-review={item.rating}>
      <div className="flex flex-wrap items-center gap-2">
        <Stars value={item.rating} t={t} size="text-base" />
        {item.title && <span className="font-semibold text-sea-900">{item.title}</span>}
        {item.origin === "demo" && <DemoBadge t={t} />}
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {[item.author, formatDay(item.created_at, locale), item.edited_at && r.edited, item.confirmed_exchange && r.confirmedExchange,
          item.experience_date && format(target === "operator" ? r.travelled : r.visited, { date: formatDay(item.experience_date, locale) }),
          item.route && format(r.route, { route: item.route })].filter(Boolean).join(" · ")}
      </p>
      {item.body && <p className="mt-2 whitespace-pre-line text-slate-800">{item.body}</p>}
      {Object.keys(item.scores).length > 0 && (
        <p className="mt-1 text-sm text-slate-600">{Object.entries(item.scores).map(([k, v]) => `${labels.get(k) ?? k} ${v}/5`).join(" · ")}</p>
      )}
      {item.response && mode !== "respond" && (
        <div className="mt-3 rounded-lg bg-sand-100 p-3" data-response>
          <p className="text-sm font-semibold text-sea-900">{target === "member" ? r.responseMember : r.response}</p>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{item.response.body}</p>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {canRespond && mode === "none" && <button type="button" className={quiet} onClick={() => setMode("respond")}>{item.response ? r.editResponse : r.respond}</button>}
        {signedIn && !item.mine && mode === "none" && (
          <button type="button" className="text-sm text-slate-600 underline" onClick={() => { setText(""); setMode("report"); }}>{r.report}</button>
        )}
      </div>
      {mode === "respond" && (
        <div className="mt-2 space-y-2">
          <textarea className={inputClass} rows={3} maxLength={1500} value={text} placeholder={r.responsePlaceholder} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className={button} disabled={text.trim().length < 2} onClick={respond}>{r.sendResponse}</button>
            <button type="button" className={quiet} onClick={() => setMode("none")}>{r.cancel}</button>
          </div>
        </div>
      )}
      {mode === "report" && (
        <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3">
          <p className="font-semibold text-sea-900">{r.reportTitle}</p>
          <label className="block text-sm font-medium">{r.reportReason}
            <select className={inputClass} value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
              {byLabel(Object.keys(r.reportReasons) as (keyof typeof r.reportReasons)[], (k) => r.reportReasons[k], locale).map((k) => <option key={k} value={k}>{r.reportReasons[k]}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">{r.reportDetails}
            <textarea className={inputClass} rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" className={button} onClick={report}>{r.sendReport}</button>
            <button type="button" className={quiet} onClick={() => setMode("none")}>{r.cancel}</button>
          </div>
        </div>
      )}
      {message && <p className={`mt-2 text-sm ${message.ok ? "text-teal-800" : "text-alert-700"}`} role="status">{message.text}</p>}
    </li>
  );
}

/** Write or edit a review. Also used for member reviews after an exchange (target "member", id = exchange). */
export function ReviewForm({ target, id, locale, t, criteria, signedIn, onSaved, startOpen = false }: {
  target: ReviewTarget; id: string; locale: Locale; t: Dictionary; criteria: Criterion[]; signedIn: boolean; onSaved: () => void; startOpen?: boolean;
}) {
  const supabase = getSupabase()!;
  const r = t.reviews;
  const [mine, setMine] = useState<MyReview | null>(null);
  const [open, setOpen] = useState(startOpen);
  const [rating, setRating] = useState(0);
  const [scores, setScores] = useState<Record<string, number | "">>({});
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [date, setDate] = useState("");
  const [route, setRoute] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: React.ReactNode } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    void supabase.rpc("review_mine", { p_target: target, p_id: id }).then(({ data }) => {
      const m = data as MyReview;
      setMine(m);
      if (m?.review) {
        setRating(m.review.rating); setScores(m.review.scores); setTitle(m.review.title ?? ""); setBody(m.review.body ?? "");
        setDate(m.review.experience_date ?? ""); setRoute(m.review.route ?? "");
      }
    });
  }, [supabase, signedIn, target, id]);

  if (!signedIn) {
    return <p className="mt-4"><Link href={href(locale, "account/sign-in")} className="font-semibold text-teal-700 underline">{r.signIn}</Link></p>;
  }
  if (!mine) return null;
  if (!mine.can_review) {
    const why = mine.reason === "confirm_email" ? r.confirmEmail : mine.reason === "own_business" ? r.ownBusiness : mine.reason === "removed" ? r.removed : null;
    return why ? <p className="mt-4 text-sm text-slate-600">{why}</p> : null;
  }
  const set = criteria.filter((c) => c.criteria_set === mine.criteria_set);
  const status = mine.review?.status;

  async function submit() {
    setBusy(true);
    setMessage(null);
    const { data, error } = await supabase.rpc("review_submit", {
      p_target: target, p_target_id: id, p_rating: rating, p_scores: cleanScores(scores, set.map((c) => c.key)),
      p_title: title || null, p_body: body || null, p_experience_date: date || null, p_route: route || null,
    });
    setBusy(false);
    if (error) return setMessage({ ok: false, text: error.message });
    const res = data as { status: string; visible_at: string | null; category?: BotCategory; matched?: string | null };
    if (res.status === "blocked") {
      return setMessage({ ok: false, text: <BlockedPost t={t} locale={locale} category={res.category!} matched={res.matched ?? null} /> });
    }
    setMessage({
      ok: true,
      text: res.status === "held" ? r.savedHeld : res.status === "awaiting_other" ? format(r.savedWaiting, { date: formatDay(res.visible_at!, locale) }) : r.saved,
    });
    setOpen(false);
    setMine((m) => (m ? { ...m, review: { ...(m.review ?? { id: "", scores: {}, title: null, body: null, experience_date: null, route: null, visible_at: null, rating }), status: res.status as never, visible_at: res.visible_at, rating } } : m));
    onSaved();
  }

  return (
    <div className="mt-4" data-review-form>
      {status && status !== "published" && (
        <p className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-900">
          {status === "held" ? r.statusHeld : status === "awaiting_other" ? format(r.statusWaiting, { date: formatDay(mine.review!.visible_at!, locale) }) : r.statusRemoved}
        </p>
      )}
      {!open ? (
        <button type="button" className={button} onClick={() => setOpen(true)}>{mine.review ? r.edit : r.write}</button>
      ) : (
        <div className="space-y-3 rounded-lg bg-slate-50 p-4">
          <fieldset>
            <legend className="text-sm font-medium">{r.yourRating}</legend>
            <div className="mt-1 flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="cursor-pointer">
                  <input type="radio" name={`rating-${id}`} value={n} checked={rating === n} onChange={() => setRating(n)} className="peer sr-only" />
                  <span aria-hidden="true" className={`text-3xl peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-teal-600 ${n <= rating ? "text-amber-600" : "text-slate-300"}`}>★</span>
                  <span className="sr-only">{format(r.starsLabel, { stars: n })}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {set.length > 0 && (
            <fieldset>
              <legend className="text-sm font-medium">{r.optionalScores}</legend>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {set.map((c) => (
                  <label key={c.key} className="flex items-center justify-between gap-2 text-sm">
                    {criterionLabel(c, locale)}
                    <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={scores[c.key] ?? ""}
                      onChange={(e) => setScores((s) => ({ ...s, [c.key]: e.target.value ? Number(e.target.value) : "" }))}>
                      <option value="">{r.notRated}</option>
                      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block text-sm font-medium">{r.reviewTitle}
            <input className={inputClass} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block text-sm font-medium">{r.reviewBody}
            <textarea className={inputClass} rows={4} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`body-hint-${id}`} />
            <span id={`body-hint-${id}`} className="mt-0.5 block text-xs text-slate-500">{r.bodyHint}</span>
          </label>
          {target !== "member" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium">{r.experienceDate}
                <input className={inputClass} type="date" max={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {target === "operator" && (
                <label className="block text-sm font-medium">{r.routeLabel}
                  <input className={inputClass} maxLength={120} value={route} onChange={(e) => setRoute(e.target.value)} />
                </label>
              )}
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" className={button} disabled={rating < 1 || busy} onClick={submit}>{r.submit}</button>
            <button type="button" className={quiet} onClick={() => setOpen(false)}>{r.cancel}</button>
          </div>
        </div>
      )}
      {message && (message.ok ? <p className="mt-2 text-sm text-teal-800" role="status">{message.text}</p> : <Notice tone="error">{message.text}</Notice>)}
    </div>
  );
}
