"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { OperatorSettings } from "@/components/admin/operator-settings";
import { buttonPrimary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { refreshSiteState } from "@/components/site-state";
import { href } from "@/lib/routes";

interface Flag { key: string; enabled: boolean; description: string }
interface Category { id: string; module: string; slug: string; name_en: string; name_cy: string; active: boolean; requires_approval: boolean; prohibited: boolean }
interface Setting { key: string; value: unknown; is_public: boolean; description: string | null }
interface Translation { key: string; locale: "en" | "cy"; value: string; reviewed_by_fluent_speaker: boolean }

export function AdminSettings() {
  return (
    <div className="space-y-10">
      <MainSwitches />
      <Flags />
      <Categories />
      <OperatorSettings />
      <SiteSettings />
      <Translations />
    </div>
  );
}

const PUFFIN_FLAG = "module.puffin_card";

/** The switches the owner uses most, with what each one does. */
function MainSwitches() {
  const { supabase, t, locale } = useAdmin();
  const s = t.admin.settings;
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("feature_flags").select("enabled").eq("key", PUFFIN_FLAG).single();
    if (error) feedback.fail(error);
    else setOn(data.enabled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function toggle() {
    setBusy(true);
    const { error } = await supabase.from("feature_flags").update({ enabled: !on }).eq("key", PUFFIN_FLAG);
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    await Promise.all([load(), refreshSiteState()]);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="puffin-heading" className={card} data-puffin-switch={on === null ? "loading" : on ? "on" : "off"}>
        <h2 id="puffin-heading" className="text-xl font-bold text-sea-900">{s.puffinTitle}</h2>
        <label className="mt-3 flex items-center gap-3 font-medium">
          <input type="checkbox" role="switch" checked={on ?? false} disabled={on === null || busy} onChange={() => void toggle()}
            className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-slate-400 transition-colors before:absolute before:left-1 before:top-1 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:bg-teal-600 checked:before:translate-x-5 disabled:opacity-60" />
          {s.puffinSwitch}
        </label>
        {on !== null && <p className="mt-3 text-slate-700">{on ? s.puffinOn : s.puffinOff}</p>}
        <p className="mt-2 text-sm text-slate-600">{s.puffinCards}</p>
        {feedback.node}
      </section>
      <section aria-labelledby="site-live-heading" className={card}>
        <h2 id="site-live-heading" className="text-xl font-bold text-sea-900">{s.siteLiveTitle}</h2>
        <p className="mt-3"><Link className="font-semibold text-teal-700 underline" href={href(locale, "admin/launch")}>{s.siteLiveLink}</Link></p>
      </section>
    </div>
  );
}

function Flags() {
  const { supabase, t } = useAdmin();
  const s = t.admin.settings;
  const [flags, setFlags] = useState<Flag[]>([]);
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("feature_flags").select("key, enabled, description").not("key", "in", `(${PUFFIN_FLAG},pass.resident_card,pass.visitor_card,founding.open)`).order("key");
    if (error) feedback.fail(error);
    else setFlags(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function toggle(flag: Flag) {
    const { error } = await supabase.from("feature_flags").update({ enabled: !flag.enabled }).eq("key", flag.key);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    void load();
  }

  return (
    <section aria-labelledby="flags-heading" className={card}>
      <h2 id="flags-heading" className="text-xl font-bold text-sea-900">{s.flagsTitle}</h2>
      <ul className="mt-3 divide-y divide-slate-100">
        {flags.map((f) => (
          <li key={f.key} className="flex items-center justify-between gap-4 py-2">
            <span>
              <span className="block font-medium">{f.description}</span>
              <code className="text-xs text-slate-500">{f.key}</code>
            </span>
            <label className="flex items-center gap-2">
              <span className="sr-only">{f.description}</span>
              <input type="checkbox" role="switch" checked={f.enabled} onChange={() => toggle(f)} className="h-5 w-5" />
            </label>
          </li>
        ))}
      </ul>
      {feedback.node}
    </section>
  );
}

function Categories() {
  const { supabase, t, locale } = useAdmin();
  const s = t.admin.settings;
  const [rows, setRows] = useState<Category[]>([]);
  const [module, setModule] = useState("freebay");
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("categories")
      .select("id, module, slug, name_en, name_cy, active, requires_approval, prohibited")
      .order("module")
      .order("sort_order");
    if (error) feedback.fail(error);
    else setRows(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  const modules = [...new Set(rows.map((r) => r.module))];

  async function update(row: Category, field: "active" | "requires_approval" | "prohibited") {
    const { error } = await supabase.from("categories").update({ [field]: !row[field] }).eq("id", row.id);
    if (error) return feedback.fail(error);
    void load();
  }

  return (
    <section aria-labelledby="cat-heading" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="cat-heading" className="text-xl font-bold text-sea-900">{s.categoriesTitle}</h2>
        <label className="flex items-center gap-2 text-sm">
          {s.module}
          <select value={module} onChange={(e) => setModule(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
            {modules.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="text-slate-600">
            <tr>
              <th scope="col" className="py-2 pr-3">{t.admin.members.name}</th>
              <th scope="col" className="px-3 py-2">{s.active}</th>
              <th scope="col" className="px-3 py-2">{s.requiresApproval}</th>
              <th scope="col" className="px-3 py-2">{s.prohibited}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.filter((r) => r.module === module).map((r) => (
              <tr key={r.id}>
                <td className="py-2 pr-3">{locale === "cy" ? r.name_cy : r.name_en} <code className="text-xs text-slate-500">{r.slug}</code></td>
                {(["active", "requires_approval", "prohibited"] as const).map((field) => (
                  <td key={field} className="px-3 py-2">
                    <input type="checkbox" checked={r[field]} onChange={() => update(r, field)} aria-label={`${r.name_en}: ${field}`} className="h-4 w-4" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {feedback.node}
    </section>
  );
}

// Edited with their own forms: who runs the site (above) and the founding offer (Admin → Commercial).
const ownForms = ["legal.operator", "founding.places", "founding.months", "founding.plan", "plans.reminder_days"];

function SiteSettings() {
  const { supabase, t } = useAdmin();
  const s = t.admin.settings;
  const [rows, setRows] = useState<Setting[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("site_settings").select("key, value, is_public, description").order("key");
    if (error) return feedback.fail(error);
    setRows(data.filter((r) => !ownForms.includes(r.key)));
    setDrafts(Object.fromEntries(data.map((r) => [r.key, JSON.stringify(r.value, null, 0)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function save(key: string) {
    let value: unknown;
    try {
      value = JSON.parse(drafts[key] ?? "");
    } catch {
      return feedback.fail(s.invalidJson);
    }
    const { error } = await supabase.from("site_settings").update({ value }).eq("key", key);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    void load();
  }

  return (
    <section aria-labelledby="site-heading" className={card}>
      <h2 id="site-heading" className="text-xl font-bold text-sea-900">{s.siteTitle}</h2>
      <ul className="mt-3 space-y-4">
        {rows.map((r) => (
          <li key={r.key}>
            <label className="block">
              <span className="block font-medium">{r.description ?? r.key}</span>
              <code className="text-xs text-slate-500">{r.key}</code>
              <div className="mt-1 flex gap-2">
                <input
                  value={drafts[r.key] ?? ""}
                  onChange={(e) => setDrafts((d) => ({ ...d, [r.key]: e.target.value }))}
                  className={inputClass + " mt-0 font-mono text-sm"}
                  spellCheck={false}
                />
                <button type="button" className={buttonPrimary} onClick={() => save(r.key)}>{t.admin.common.save}</button>
              </div>
            </label>
          </li>
        ))}
      </ul>
      {feedback.node}
    </section>
  );
}

function Translations() {
  const { supabase, t } = useAdmin();
  const s = t.admin.settings;
  const [rows, setRows] = useState<Translation[]>([]);
  const [draft, setDraft] = useState<Translation>({ key: "", locale: "cy", value: "", reviewed_by_fluent_speaker: false });
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("translations").select("key, locale, value, reviewed_by_fluent_speaker").order("key");
    if (error) feedback.fail(error);
    else setRows(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function upsert(row: Translation) {
    if (!/^[a-zA-Z0-9_.]+$/.test(row.key) || !row.value.trim()) return feedback.fail(t.auth.genericError);
    const { error } = await supabase.from("translations").upsert(row);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    setDraft({ key: "", locale: "cy", value: "", reviewed_by_fluent_speaker: false });
    void load();
  }

  return (
    <section aria-labelledby="tr-heading" className={card}>
      <h2 id="tr-heading" className="text-xl font-bold text-sea-900">{s.translationsTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{s.translationsIntro}</p>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={`${r.key}-${r.locale}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><code>{r.key}</code> <span className="uppercase text-slate-500">{r.locale}</span>: {r.value}</span>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={r.reviewed_by_fluent_speaker} onChange={() => upsert({ ...r, reviewed_by_fluent_speaker: !r.reviewed_by_fluent_speaker })} />
                {s.reviewed}
              </label>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-4 grid gap-2 sm:grid-cols-[1fr_6rem_2fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          void upsert(draft);
        }}
      >
        <label className="block text-sm"><span className="font-medium">{s.key}</span>
          <input value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} placeholder="home.heroTitle" className={inputClass} />
        </label>
        <label className="block text-sm"><span className="font-medium">{s.language}</span>
          <select value={draft.locale} onChange={(e) => setDraft({ ...draft, locale: e.target.value as "en" | "cy" })} className={inputClass}>
            <option value="cy">CY</option>
            <option value="en">EN</option>
          </select>
        </label>
        <label className="block text-sm"><span className="font-medium">{s.text}</span>
          <input value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} className={inputClass} />
        </label>
        <button type="submit" className={buttonPrimary + " self-end"}>{s.addOverride}</button>
      </form>
      {feedback.node}
    </section>
  );
}
