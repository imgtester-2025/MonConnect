"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { card, useFeedback } from "@/components/admin/ui";
import { refreshSiteState } from "@/components/site-state";

/** One on/off switch for a whole section of the site, backed by a feature flag. */
export function SectionSwitch({ flag, name, title, label, onText, offText, children }: {
  flag: string; name: string; title: string; label: string; onText: string; offText: string; children?: React.ReactNode;
}) {
  const { supabase, t } = useAdmin();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("feature_flags").select("enabled").eq("key", flag).single();
    if (error) feedback.fail(error);
    else setOn(data.enabled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, flag]);
  useEffect(() => void load(), [load]);

  async function toggle() {
    setBusy(true);
    const { error } = await supabase.from("feature_flags").update({ enabled: !on }).eq("key", flag);
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    await Promise.all([load(), refreshSiteState()]);
  }

  return (
    <section aria-labelledby={`${name}-heading`} className={card} {...{ [`data-${name}-switch`]: on === null ? "loading" : on ? "on" : "off" }}>
      <h2 id={`${name}-heading`} className="text-xl font-bold text-sea-900">{title}</h2>
      <label className="mt-3 flex items-center gap-3 font-medium">
        <input type="checkbox" role="switch" checked={on ?? false} disabled={on === null || busy} onChange={() => void toggle()}
          className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-slate-400 transition-colors before:absolute before:left-1 before:top-1 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:bg-teal-600 checked:before:translate-x-5 disabled:opacity-60" />
        {label}
      </label>
      {on !== null && <p className="mt-3 text-slate-700">{on ? onText : offText}</p>}
      {children}
      {feedback.node}
    </section>
  );
}
