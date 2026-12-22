"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { operatorFields, parseOperator, type Operator, type OperatorField } from "@/lib/operator";

/** The name and contact details shown on the privacy, terms and help pages. */
export function OperatorSettings() {
  const { supabase, t } = useAdmin();
  const o = t.legal.operator;
  const [draft, setDraft] = useState<Operator | null>(null);
  const feedback = useFeedback(t);
  useEffect(() => {
    void supabase.from("site_settings").select("value").eq("key", "legal.operator").maybeSingle()
      .then(({ data, error }) => (error ? feedback.fail(error) : setDraft(parseOperator(data?.value))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  if (!draft) return feedback.node;
  const labels: Record<OperatorField, string> = { name: o.name, company_number: o.company, address: o.address, email: o.email, ico_number: o.ico };

  return (
    <form
      aria-labelledby="operator-settings-heading"
      className={card}
      onSubmit={async (e) => {
        e.preventDefault();
        const value = parseOperator(draft);
        const { data, error } = await supabase.from("site_settings").update({ value }).eq("key", "legal.operator").select("key");
        if (error || !data?.length) return feedback.fail(error ?? t.auth.genericError);
        setDraft(value);
        feedback.ok(t.admin.common.saved);
      }}
    >
      <h2 id="operator-settings-heading" className="text-xl font-bold text-sea-900">{t.legal.admin.title}</h2>
      <p className="mt-1 text-sm text-slate-600">{t.legal.admin.intro}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {operatorFields.map((f) => (
          <label key={f} className="block text-sm font-medium">
            {labels[f]}
            <input name={`operator-${f}`} type={f === "email" ? "email" : "text"} value={draft[f]} maxLength={300} className={inputClass}
              onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} />
          </label>
        ))}
      </div>
      <button type="submit" className={`${buttonPrimary} mt-3`}>{t.admin.common.save}</button>
      {feedback.node}
    </form>
  );
}
