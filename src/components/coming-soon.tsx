import type { Dictionary } from "@/lib/i18n";
import { format } from "@/lib/i18n";

/**
 * Honest status for a section that isn't built yet. It never shows sample results
 * or pretends the feature works (spec §13.2: no placeholder presented as operational).
 */
export function ComingSoon({ t, title, body, phase }: { t: Dictionary; title: string; body: string; phase: number }) {
  return (
    <section className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-sea-900">{title}</h1>
      <p className="mt-3 text-lg text-slate-700">{body}</p>
      <div className="mt-8 rounded-lg border border-dashed border-sea-700/40 bg-white p-6">
        <p className="font-semibold text-sea-900">{t.status.noDataYet}</p>
        <p className="mt-1 text-slate-700">{format(t.status.comingInPhase, { phase })}</p>
      </div>
    </section>
  );
}
