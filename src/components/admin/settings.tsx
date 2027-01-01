"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DONATIONS_FLAG } from "@/components/admin/donations";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { AlertSettings } from "@/components/admin/alert-settings";
import { OperatorSettings } from "@/components/admin/operator-settings";
import { RADIO_FLAG, RadioSwitch } from "@/components/admin/radio";
import { SectionSwitch } from "@/components/admin/section-switch";
import { useSiteState } from "@/components/site-state";
import { EMAIL_APPROVAL_FLAG, SIGNUP_FLAG } from "@/components/admin/signups";
import { SocialSettings } from "@/components/admin/social-settings";
import { ToolLink } from "@/components/admin/tool-link";
import { buttonPrimary, card, useFeedback } from "@/components/admin/ui";
import { WELCOME_FLAG, WELCOME_SETTING } from "@/components/admin/welcome";
import { inputClass } from "@/components/auth/field";
import { ISLANDER_FLAG } from "@/lib/magazine";
import { menuSetting } from "@/lib/menu";
import { href } from "@/lib/routes";
import { byLabel } from "@/lib/sort";

interface Flag { key: string; enabled: boolean; description: string }
interface Category { id: string; module: string; slug: string; name_en: string; name_cy: string; active: boolean; requires_approval: boolean; prohibited: boolean }
interface Setting { key: string; value: unknown; is_public: boolean; description: string | null }
interface Translation { key: string; locale: "en" | "cy"; value: string; reviewed_by_fluent_speaker: boolean }

export function AdminSettings() {
  return (
    <AdminTools section="settings" panels={{
      switches: <MainSwitches />, operator: <OperatorSettings />, alerts: <AlertSettings />, social: <SocialSettings />, features: <Flags />,
      categories: <Categories />, site: <SiteSettings />, wording: <Translations />,
    }} />
  );
}

const PUFFIN_FLAG = "module.puffin_card";
const PUFFIN_SOON_FLAG = "module.puffin_coming_soon";
const CHARITY_FLAG = "module.charity";
const FREEBAY_FLAG = "module.freebay";
const FOR_SALE_FLAG = "module.for_sale";
const SEARCH_FLAG = "site.search_engines";
const LOCAL_RADIO_FLAG = "module.local_radio";

/** The switches the owner uses most, with what each one does. */
function MainSwitches() {
  const { t, locale } = useAdmin();
  const { signupApproval, signupByEmail } = useSiteState();
  const s = t.admin.settings;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <SectionSwitch flag={SEARCH_FLAG} name="search-engines" title={s.searchTitle} label={s.searchSwitch} onText={s.searchOn} offText={s.searchOff}>
        <p className="mt-2 text-sm text-slate-600">{s.searchNote}</p>
      </SectionSwitch>
      <SectionSwitch flag={SIGNUP_FLAG} name="signups" title={s.signupsTitle} label={s.signupsSwitch} onText={signupByEmail ? s.signupsOnByEmail : s.signupsOn} offText={s.signupsOff}>
        <p className="mt-2 text-sm text-slate-600">{s.signupsNote}</p>
        <p className="mt-2"><ToolLink to="members" tool="waiting" className="font-semibold text-teal-700 underline">{s.signupsLink}</ToolLink></p>
      </SectionSwitch>
      <SectionSwitch flag={EMAIL_APPROVAL_FLAG} name="email-approval" title={s.emailApprovalTitle} label={s.emailApprovalSwitch}
        onText={signupApproval ? s.emailApprovalOn : s.emailApprovalUnused} offText={s.emailApprovalOff}>
        <p className="mt-2 text-sm text-slate-600">{s.emailApprovalNote}</p>
      </SectionSwitch>
      <SectionSwitch flag={FOR_SALE_FLAG} name="for-sale" title={s.forSaleTitle} label={s.forSaleSwitch} onText={s.forSaleOn} offText={s.forSaleOff}>
        <p className="mt-2 text-sm text-slate-600">{s.marketNote}</p>
        <p className="mt-2 text-sm text-slate-600">{s.marketShops}</p>
      </SectionSwitch>
      <SectionSwitch flag={FREEBAY_FLAG} name="freebay" title={s.freebayTitle} label={s.freebaySwitch} onText={s.freebayOn} offText={s.freebayOff}>
        <p className="mt-2 text-sm text-slate-600">{s.marketNote}</p>
        <p className="mt-2 text-sm text-slate-600">{s.marketShops}</p>
      </SectionSwitch>
      <SectionSwitch flag={PUFFIN_FLAG} name="puffin" title={s.puffinTitle} label={s.puffinSwitch} onText={s.puffinOn} offText={s.puffinOff}>
        <p className="mt-2 text-sm text-slate-600">{s.puffinCards}</p>
      </SectionSwitch>
      <SectionSwitch flag={PUFFIN_SOON_FLAG} name="puffin-soon" title={s.puffinSoonTitle} label={s.puffinSoonSwitch} onText={s.puffinSoonOn} offText={s.puffinSoonOff}>
        <p className="mt-2 text-sm text-slate-600">{s.puffinSoonNote}</p>
      </SectionSwitch>
      <SectionSwitch flag={CHARITY_FLAG} name="charity" title={s.charityTitle} label={s.charitySwitch} onText={s.charityOn} offText={s.charityOff}>
        <p className="mt-2 text-sm text-slate-600">{s.charityNote}</p>
      </SectionSwitch>
      <SectionSwitch flag={LOCAL_RADIO_FLAG} name="radio" title={s.radioTitle} label={s.radioSwitch} onText={s.radioOn} offText={s.radioOff} />
      <RadioSwitch>
        <p className="mt-2"><Link className="font-semibold text-teal-700 underline" href={href(locale, "admin/radio")}>{t.admin.radio.manage}</Link></p>
      </RadioSwitch>
      <section aria-labelledby="site-live-heading" className={card}>
        <h2 id="site-live-heading" className="text-lg font-bold text-sea-900">{s.siteLiveTitle}</h2>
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
    const { data, error } = await supabase.from("feature_flags").select("key, enabled, description").not("key", "in", `(${SEARCH_FLAG},${SIGNUP_FLAG},${EMAIL_APPROVAL_FLAG},${WELCOME_FLAG},${PUFFIN_FLAG},${PUFFIN_SOON_FLAG},${CHARITY_FLAG},${FREEBAY_FLAG},${FOR_SALE_FLAG},${LOCAL_RADIO_FLAG},${ISLANDER_FLAG},${RADIO_FLAG},pass.resident_card,pass.visitor_card,founding.open,${DONATIONS_FLAG})`).order("key");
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
      <h2 id="flags-heading" className="text-lg font-bold text-sea-900">{s.flagsTitle}</h2>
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
        <h2 id="cat-heading" className="text-lg font-bold text-sea-900">{s.categoriesTitle}</h2>
        <label className="flex items-center gap-2 text-sm">
          {s.module}
          <select value={module} onChange={(e) => setModule(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
            {byLabel(modules, (m) => m, locale).map((m) => <option key={m} value={m}>{m}</option>)}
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

// Edited with their own forms: who runs the site and the social links (above), the menu (Admin → Menu editor), and the founding offer (Admin → Commercial).
const ownForms = ["legal.operator", "social.links", menuSetting, "founding.places", "founding.months", "founding.plan", "plans.reminder_days", WELCOME_SETTING];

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
      <h2 id="site-heading" className="text-lg font-bold text-sea-900">{s.siteTitle}</h2>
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
      <h2 id="tr-heading" className="text-lg font-bold text-sea-900">{s.translationsTitle}</h2>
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
