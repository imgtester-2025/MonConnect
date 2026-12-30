"use client";

import { useState } from "react";
import { inputClass } from "@/components/auth/field";
import { buttonPrimary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { fieldLabel, localName } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import { asLayout, factsFor, listsFor, pageLayouts, registrationHint } from "@/lib/business/layouts";
import { has } from "@/lib/business/model";
import { format } from "@/lib/i18n";
import { byLabel } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

/** Page type, "Good to know" facts and registrations. Other plans see what the feature adds. */
export function PageSetup({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const s = ctx.t.business.tailored;
  const [choice, setChoice] = useState(ctx.org.page_layout ?? "");
  const [facts, setFacts] = useState<string[]>(ctx.org.page_facts);
  const [registrations, setRegistrations] = useState(ctx.org.registrations ?? "");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fromCategory = asLayout(ctx.org.category?.page_layout);
  const layout = choice ? asLayout(choice) : fromCategory;
  const category = ctx.org.category;
  const offered = factsFor(layout, category?.slug);
  const hint = registrationHint(layout, category?.slug);
  const askRegistrations = hint !== null || registrations !== "";
  const box = "rounded-xl bg-white p-5 shadow-sm";

  if (!has(ctx.ent, "tailored_page")) {
    return (
      <section className={box} data-page-setup="locked">
        <h3 className="text-lg font-bold text-sea-900">{s.setupTitle}</h3>
        <p className="mt-2 text-sm text-slate-600">{format(s.lockedIntro, { plan: ctx.planFor("tailored_page") })}</p>
      </section>
    );
  }

  async function save(row: Record<string, unknown>) {
    setBusy(true);
    const { error } = await supabase.from("organisations").update(row).eq("id", ctx.org.id);
    setBusy(false);
    setStatus(error ? { ok: false, text: errorText(error) } : { ok: true, text: s.saved });
    if (!error) await ctx.reload();
    return !error;
  }

  return (
    <form
      className={`${box} space-y-4`}
      data-page-setup="open"
      onSubmit={async (ev) => {
        ev.preventDefault();
        await save({ page_facts: offered.filter((f) => facts.includes(f)), registrations: registrations.trim() || null });
      }}
    >
      <div>
        <h3 className="text-lg font-bold text-sea-900">{s.setupTitle}</h3>
        <p className="mt-1 text-sm text-slate-600">{s.setupIntro}</p>
      </div>
      <label className={fieldLabel}>
        {s.type}
        <select value={choice} disabled={busy} onChange={async (ev) => {
          // Saved at once, so the options and lists below always match the type shown here.
          const before = choice;
          setChoice(ev.target.value);
          if (!(await save({ page_layout: ev.target.value || null }))) setChoice(before);
        }} className={inputClass} aria-describedby="page-type-hint">
          <option value="">{format(s.fromCategory, { type: s.types[fromCategory] })}</option>
          {byLabel([...pageLayouts], (l) => s.types[l], ctx.locale).map((l) => <option key={l} value={l}>{s.types[l]}</option>)}
        </select>
        <span id="page-type-hint" className="mt-0.5 block text-xs font-normal text-slate-500">
          {format(s.gives, { lists: listsFor(layout).map((l) => s.lists[l].items).join(", ") })}
        </span>
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-slate-800">{format(s.factsFor, { name: category && !choice ? localName(category, ctx.locale) : s.types[layout] })}</legend>
        <p className="text-xs text-slate-500">{s.factsHint}</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {offered.map((f) => (
            <label key={f} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={facts.includes(f)}
                onChange={(ev) => setFacts((now) => (ev.target.checked ? [...now, f] : now.filter((x) => x !== f)))} />
              {s.facts[f]}
            </label>
          ))}
        </div>
      </fieldset>
      {askRegistrations && <label className={fieldLabel}>
        {s.registrations}
        <input value={registrations} onChange={(ev) => setRegistrations(ev.target.value)} maxLength={300} className={inputClass} aria-describedby="registrations-hint" />
        <span id="registrations-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{s.registrationHints[hint ?? "general"]}</span>
      </label>}
      <button type="submit" className={buttonPrimary} disabled={busy}>{s.save}</button>
      {status && <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}
    </form>
  );
}
