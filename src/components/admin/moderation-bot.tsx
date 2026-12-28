"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { isValidReason } from "@/lib/admin/access";
import type { MemberStatus } from "@/lib/auth/permissions";
import { publicEnv } from "@/lib/env";
import { format } from "@/lib/i18n";
import { botCategories, numbersValid, type BotCategory } from "@/lib/moderation";
import { byLabel } from "@/lib/sort";

interface Appeal {
  id: string;
  member: string;
  member_status: MemberStatus;
  strikes: number;
  category: BotCategory;
  title: string;
  excerpt: string | null;
  matched: string[] | null;
  reason_en: string | null;
  reason_cy: string | null;
  created_at: string;
  appeal: string;
  appealed_at: string;
}

interface BotState {
  mode: "on" | "suggest" | "off";
  approval_at: number;
  ban_at: number;
  strike_days: number;
  photos_without_ai: "hold" | "publish";
  ai_enabled: boolean;
  ai_model: string;
  ai_monthly_checks: number;
  scheduling_available: boolean;
  usage: { checks: number } | null;
  counts: { passed: number; held: number; blocked: number; overruled: number };
  appeals: Appeal[];
}

type Outcome = "passed" | "held" | "would_block" | "blocked";
interface Decision {
  id: string;
  member: string | null;
  kind: "listing" | "event" | "review";
  title: string;
  excerpt: string;
  source: "rules" | "ai" | "staff";
  outcome: Outcome;
  category: BotCategory | null;
  matched: string[];
  reason_en: string | null;
  reason_cy: string | null;
  overruled_at: string | null;
  overruled_note: string | null;
  created_at: string;
  strike: boolean;
}

interface Rule {
  id: string;
  category: BotCategory;
  action: "block" | "hold";
  label: string;
  active: boolean;
  built_in: boolean;
}

const heading = "text-xl font-bold text-sea-900";
const functionUrl = () => `${(publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}/functions/v1/moderate-content`;

export function AdminBot() {
  const { supabase, t } = useAdmin();
  const b = t.moderation.admin;
  const [state, setState] = useState<BotState | null>(null);
  /** Goes up when something elsewhere on the page changes the log. */
  const [round, setRound] = useState(0);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_moderation_bot");
    if (error) return feedback.fail(error);
    setState(data as BotState);
    setRound((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  if (!state) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;
  return (
    <div data-bot-mode={state.mode}>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{b.intro}</p>
      <section className="mb-4" aria-labelledby="month-heading">
        <h2 id="month-heading" className="font-semibold text-slate-600">{b.month}</h2>
        <dl className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 lg:grid-cols-4">
          {(["passed", "held", "blocked", "overruled"] as const).map((k) => (
            <div key={k} className="flex flex-col-reverse bg-white px-3 py-2">
              <dt className="text-sm text-slate-600">{b.counts[k]}</dt>
              <dd className="text-2xl font-bold text-sea-900">{state.counts[k]}</dd>
            </div>
          ))}
        </dl>
      </section>
      <AdminTools section="bot" panels={{
        appeals: <Appeals appeals={state.appeals} onChanged={load} />,
        decisions: <Log round={round} onChanged={load} />,
        rules: (
          <Settings key={JSON.stringify([state.mode, state.approval_at, state.ban_at, state.strike_days, state.photos_without_ai, state.ai_model, state.ai_monthly_checks, state.ai_enabled])}
            state={state} onChanged={load} />
        ),
        words: <Words />,
      }} />
    </div>
  );
}

function Appeals({ appeals, onChanged }: { appeals: Appeal[]; onChanged: () => Promise<void> }) {
  const { t } = useAdmin();
  const a = t.moderation.admin.appeals;
  const feedback = useFeedback(t);
  return (
    <section aria-labelledby="appeals-heading">
      <h2 id="appeals-heading" className={heading}>{a.title}</h2>
      <p className="mt-1 text-sm text-slate-600">{appeals.length ? a.help : a.none}</p>
      {feedback.node}
      <ul className="mt-3 grid gap-3 xl:grid-cols-2">
        {appeals.map((x) => <AppealCard key={x.id} appeal={x} onDone={async () => { feedback.ok(a.done); await onChanged(); }} />)}
      </ul>
    </section>
  );
}

/** The words the rules found, or the AI's reason in the administrator's language. */
function useWhy() {
  const { t, locale } = useAdmin();
  return (d: { matched: string[] | null; reason_en: string | null; reason_cy: string | null }) =>
    (locale === "cy" ? d.reason_cy : d.reason_en) || (d.matched?.length ? format(t.moderation.admin.log.found, { words: d.matched.join(", ") }) : null);
}

function AppealCard({ appeal, onDone }: { appeal: Appeal; onDone: () => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.moderation.admin.appeals;
  const why = useWhy()(appeal);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function decide(keep: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_decide_appeal", { p_strike: appeal.id, p_keep: keep, p_note: note });
    setBusy(false);
    if (error) return feedback.fail(error);
    await onDone();
  }

  return (
    <li className={card} data-appeal={appeal.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{t.moderation.categories[appeal.category]}: “{appeal.title}”</p>
        <p className="text-xs text-slate-500">{formatDate(appeal.appealed_at, locale)}</p>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {format(a.member, { name: appeal.member, strikes: appeal.strikes, status: t.admin.members.statuses[appeal.member_status] })}
      </p>
      {appeal.excerpt && <p className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{appeal.excerpt}</p>}
      {why && <p className="mt-1 text-sm">{why}</p>}
      <p className="mt-3 text-sm font-medium">{a.says}</p>
      <blockquote className="whitespace-pre-wrap border-l-4 border-teal-600 bg-slate-50 p-2 text-sm">{appeal.appeal}</blockquote>
      <label className="mt-3 block text-sm font-medium">
        {a.answer}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className={inputClass} />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={buttonPrimary} disabled={busy || !isValidReason(note)} onClick={() => void decide(false)}>{a.remove}</button>
        <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)} onClick={() => void decide(true)}>{a.keep}</button>
      </div>
      {feedback.node}
    </li>
  );
}

function Settings({ state, onChanged }: { state: BotState; onChanged: () => Promise<void> }) {
  const { supabase, t } = useAdmin();
  const { mode: m, ai } = t.moderation.admin;
  const [mode, setMode] = useState(state.mode);
  const [numbers, setNumbers] = useState({
    approvalAt: String(state.approval_at), banAt: String(state.ban_at), days: String(state.strike_days), monthly: String(state.ai_monthly_checks),
  });
  const [photos, setPhotos] = useState(state.photos_without_ai);
  const [model, setModel] = useState(state.ai_model);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  const read = (v: string) => (v.trim() === "" ? NaN : Number(v));
  const n = { approvalAt: read(numbers.approvalAt), banAt: read(numbers.banAt), days: read(numbers.days), monthly: read(numbers.monthly) };
  const valid = numbersValid(n);

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_moderation_bot", {
      p_mode: mode, p_approval_at: n.approvalAt, p_ban_at: n.banAt, p_strike_days: n.days,
      p_photos_without_ai: photos, p_ai_model: model, p_ai_monthly: n.monthly,
    });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    await onChanged();
  }

  const number = (key: keyof typeof numbers, label: string, max: number, help?: string) => (
    <label className="block text-sm font-medium">
      {label}
      <input type="number" inputMode="numeric" min={0} max={max} value={numbers[key]} onChange={(e) => setNumbers((v) => ({ ...v, [key]: e.target.value }))}
        className={`${inputClass} max-w-40`} aria-invalid={!valid} />
      {help && <span className="mt-1 block font-normal text-slate-600">{help}</span>}
    </label>
  );

  return (
    <form className="grid items-start gap-6 xl:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <section aria-labelledby="mode-heading" className={`${card} space-y-4`}>
        <h2 id="mode-heading" className={heading}>{m.title}</h2>
        <fieldset>
          <legend className="sr-only">{m.title}</legend>
          <div className="space-y-2">
            {(["on", "suggest", "off"] as const).map((k) => (
              <label key={k} className="flex items-start gap-2">
                <input type="radio" name="bot-mode" value={k} checked={mode === k} onChange={() => setMode(k)} className="mt-1.5" />
                <span><span className="font-medium">{m[k]}</span><span className="block text-sm text-slate-600">{m[`${k}Help`]}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        {number("approvalAt", m.approvalAt, 9)}
        {number("banAt", m.banAt, 10)}
        {number("days", m.days, 3650)}
        <p className="text-sm text-slate-600">{m.termsNote}</p>
        <label className="block text-sm font-medium">
          {m.photos}
          <select value={photos} onChange={(e) => setPhotos(e.target.value as BotState["photos_without_ai"])} className={inputClass}>
            <option value="hold">{m.hold}</option>
            <option value="publish">{m.publish}</option>
          </select>
        </label>
        {!valid && <p role="alert" className="text-sm text-alert-700">{m.numbers}</p>}
        <button type="submit" className={buttonPrimary} disabled={busy || !valid}>{t.admin.common.save}</button>
        {feedback.node}
      </section>

      <section aria-labelledby="ai-heading" className={`${card} space-y-4`}>
        <h2 id="ai-heading" className={heading}>{ai.title}</h2>
        <p className="text-slate-700">{ai.help}</p>
        <AiSwitch state={state} onChanged={onChanged} />
        <label className="block text-sm font-medium">
          {ai.model}
          <select value={model} onChange={(e) => setModel(e.target.value)} className={inputClass}>
            <option value="claude-opus-5-6">{ai.opus}</option>
            <option value="claude-haiku-5-5">{ai.haiku}</option>
          </select>
          <span className="mt-1 block font-normal text-slate-600">{ai.costNote}</span>
        </label>
        {number("monthly", ai.monthly, 100_000, ai.monthlyHelp)}
        <p className="text-sm">{format(ai.usage, { checks: state.usage?.checks ?? 0, limit: state.ai_monthly_checks })}</p>
        <button type="submit" className={buttonSecondary} disabled={busy || !valid}>{t.admin.common.save}</button>
      </section>
    </form>
  );
}

/** Turning the AI check on first makes sure that the service is there and has its key. */
function AiSwitch({ state, onChanged }: { state: BotState; onChanged: () => Promise<void> }) {
  const { supabase, t } = useAdmin();
  const { ai } = t.moderation.admin;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const feedback = useFeedback(t);

  async function set(enabled: boolean) {
    setBusy(true);
    setProblem(null);
    if (enabled) {
      const { data, error } = await supabase.functions.invoke("moderate-content", { body: { action: "status" } });
      const missing = error ? ai.noFunction : !(data as { configured?: boolean } | null)?.configured ? ai.noKey : null;
      if (missing) {
        setBusy(false);
        return setProblem(missing);
      }
    }
    const { error } = await supabase.rpc("admin_set_moderation_ai", { p_enabled: enabled, p_function_url: enabled ? functionUrl() : null });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    await onChanged();
  }

  return (
    <div className="space-y-2" data-ai={state.ai_enabled ? "on" : "off"}>
      <p className="font-medium">{state.ai_enabled ? ai.stateOn : ai.stateOff}</p>
      {!state.ai_enabled && !state.scheduling_available ? <p className="text-sm text-slate-600">{ai.noSchedule}</p> : (
        <button type="button" className={state.ai_enabled ? buttonSecondary : buttonPrimary} disabled={busy} onClick={() => void set(!state.ai_enabled)}>
          {state.ai_enabled ? ai.turnOff : ai.turnOn}
        </button>
      )}
      {problem && <p role="alert" className="rounded-md bg-alert-100 p-2 text-sm text-alert-700">{problem}</p>}
      {feedback.node}
    </div>
  );
}

const filters = ["blocked", "held", "passed", "all"] as const;

function Log({ round, onChanged }: { round: number; onChanged: () => Promise<void> }) {
  const { supabase, t } = useAdmin();
  const l = t.moderation.admin.log;
  const [filter, setFilter] = useState<(typeof filters)[number]>("blocked");
  const [rows, setRows] = useState<Decision[] | null>(null);
  const feedback = useFeedback(t);

  useEffect(() => {
    let current = true;
    void supabase.rpc("admin_bot_decisions", { p_filter: filter, p_limit: 25 }).then(({ data, error }) => {
      if (!current) return;
      if (error) feedback.fail(error);
      else setRows(data as Decision[]);
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, filter, round]);

  return (
    <section aria-labelledby="log-heading">
      <h2 id="log-heading" className={heading}>{l.title}</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
            className={`${buttonSecondary} aria-pressed:border-sea-900 aria-pressed:bg-sea-900 aria-pressed:text-white`}>
            {l.filters[f]}
          </button>
        ))}
      </div>
      {feedback.node}
      {rows?.length === 0 && <p className="mt-3 text-slate-600">{l.none}</p>}
      <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white empty:hidden">
        {rows?.map((d) => (
          <DecisionRow key={d.id} decision={d} onOverruled={async (text) => { feedback.ok(text); await onChanged(); }} />
        ))}
      </ul>
    </section>
  );
}

function DecisionRow({ decision: d, onOverruled }: { decision: Decision; onOverruled: (text: string) => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const l = t.moderation.admin.log;
  const why = useWhy()(d);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function overrule() {
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_overrule_bot", { p_decision: d.id, p_note: note });
    setBusy(false);
    if (error) return feedback.fail(error);
    await onOverruled(data === "published" ? l.published : l.strikeRemoved);
  }

  return (
    <li className="space-y-1 p-4" data-decision={d.outcome}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-semibold">{l.kinds[d.kind]}: “{d.title}”</p>
        <p className="text-xs text-slate-500">{formatDate(d.created_at, locale)}</p>
      </div>
      <p className="text-sm text-slate-600">
        {[
          l.filters[d.outcome === "would_block" ? "held" : d.outcome], d.category && t.moderation.categories[d.category], l.sources[d.source], d.member,
          d.outcome === "blocked" && !d.overruled_at && (d.strike ? l.strike : l.noStrike),
        ].filter(Boolean).join(" · ")}
      </p>
      {d.outcome !== "passed" && d.excerpt && <p className="line-clamp-3 whitespace-pre-wrap text-sm">{d.excerpt}</p>}
      {why && <p className="text-sm">{why}</p>}
      {d.overruled_at && <p className="text-sm font-medium text-teal-700">{format(l.overruled, { note: d.overruled_note ?? "—" })}</p>}
      {d.outcome === "blocked" && !d.overruled_at && (open ? (
        <div className="space-y-2 pt-2">
          <ReasonField t={t} id={`over-${d.id}`} value={note} onChange={setNote} />
          <button type="button" className={buttonPrimary} disabled={busy || !isValidReason(note)} onClick={() => void overrule()}>{l.overrule}</button>
        </div>
      ) : (
        <button type="button" className="text-sm font-semibold text-teal-700 underline" onClick={() => setOpen(true)}>{l.overrule}</button>
      ))}
      {feedback.node}
    </li>
  );
}

function Words() {
  const { supabase, t, locale } = useAdmin();
  const w = t.moderation.admin.words;
  const [rules, setRules] = useState<Rule[]>([]);
  const [phrase, setPhrase] = useState("");
  const [category, setCategory] = useState<BotCategory>("swearing");
  const [action, setAction] = useState<Rule["action"]>("hold");
  const [except, setExcept] = useState("");
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("moderation_rules").select("id, category, action, label, active, built_in")
      .order("built_in").order("category").order("label").limit(500);
    if (error) feedback.fail(error);
    else setRules(data as Rule[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function run(fn: string, args: Record<string, unknown>) {
    const { error } = await supabase.rpc(fn, args);
    if (error) {
      feedback.fail(error);
      return false;
    }
    feedback.ok(w.saved);
    await load();
    return true;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (await run("admin_save_moderation_word", { p_phrase: phrase, p_category: category, p_action: action, p_except: except || null })) {
      setPhrase("");
      setExcept("");
    }
  }

  const actions = (value: Rule["action"], onChange: (v: Rule["action"]) => void, label?: string, rule?: BotCategory) => (
    <select value={value} onChange={(e) => onChange(e.target.value as Rule["action"])} aria-label={label} className={label ? "rounded border border-slate-300 bg-white px-2 py-1" : inputClass}
      disabled={rule === "child_safety"}>
      <option value="block">{w.block}</option>
      <option value="hold">{w.hold}</option>
    </select>
  );

  return (
    <section aria-labelledby="words-heading" className="grid items-start gap-6 xl:grid-cols-2">
      <div className={`${card} space-y-4`}>
        <h2 id="words-heading" className={heading}>{w.title}</h2>
        <p className="text-slate-700">{w.help}</p>
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium sm:col-span-2">
            {w.phrase}
            <input value={phrase} onChange={(e) => setPhrase(e.target.value)} maxLength={100} className={inputClass} />
          </label>
          <label className="block text-sm font-medium">
            {w.category}
            <select value={category} onChange={(e) => setCategory(e.target.value as BotCategory)} className={inputClass}>
              {byLabel(botCategories, (c) => t.moderation.categories[c], locale).map((c) => <option key={c} value={c}>{t.moderation.categories[c]}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">{w.action}{actions(action, setAction)}</label>
          <label className="block text-sm font-medium sm:col-span-2">
            {w.except}
            <input value={except} onChange={(e) => setExcept(e.target.value)} maxLength={500} className={inputClass} />
          </label>
          <button type="submit" className={`${buttonPrimary} justify-self-start`} disabled={phrase.trim().length < 2}>{w.add}</button>
        </form>
        {feedback.node}
        <details>
          <summary className="cursor-pointer font-semibold text-teal-700">{format(w.show, { count: rules.length })}</summary>
          <ul className="mt-3 divide-y divide-slate-200 text-sm">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <span className="min-w-40 flex-1">
                  <span className="font-medium">{r.label}</span>
                  <span className="block text-slate-600">{t.moderation.categories[r.category]} · {r.built_in ? w.builtIn : w.own}</span>
                </span>
                {actions(r.action, (v) => void run("admin_set_moderation_rule", { p_rule: r.id, p_active: r.active, p_action: v }), `${w.action}: ${r.label}`, r.category)}
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={r.active} aria-label={`${w.active}: ${r.label}`}
                    onChange={(e) => void run("admin_set_moderation_rule", { p_rule: r.id, p_active: e.target.checked, p_action: r.action })} />
                  {w.active}
                </label>
                {!r.built_in && (
                  <button type="button" className="font-semibold text-alert-700 underline" onClick={() => void run("admin_delete_moderation_rule", { p_rule: r.id })}>{w.delete}</button>
                )}
              </li>
            ))}
          </ul>
        </details>
      </div>
      <TryText />
    </section>
  );
}

function TryText() {
  const { supabase, t } = useAdmin();
  const w = t.moderation.admin.words;
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ category: BotCategory; action: Rule["action"]; matched: string }[] | null>(null);
  const feedback = useFeedback(t);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    const { data, error } = await supabase.rpc("admin_try_moderation", { p_text: text });
    if (error) return feedback.fail(error);
    feedback.clear();
    setFound(data as typeof found);
  }

  return (
    <form onSubmit={check} className={`${card} space-y-3`} data-try>
      <h2 className={heading}>{w.tryTitle}</h2>
      <p className="text-slate-700">{w.tryHelp}</p>
      <label className="block text-sm font-medium">
        {w.tryText}
        <textarea value={text} onChange={(e) => { setText(e.target.value); setFound(null); }} rows={4} maxLength={5000} className={inputClass} />
      </label>
      <button type="submit" className={buttonSecondary} disabled={!text.trim()}>{w.tryButton}</button>
      <div role="status">
        {found?.length === 0 && <p>{w.tryNone}</p>}
        <ul className="space-y-1">
          {found?.map((f, i) => (
            <li key={i}><strong>{w[f.action]}</strong> · {format(w.tryFound, { category: t.moderation.categories[f.category], words: f.matched })}</li>
          ))}
        </ul>
      </div>
      {feedback.node}
    </form>
  );
}
