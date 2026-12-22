import type { PlanInfo } from "@/components/business/plan";
import { formatPence, planPrice, yearlySaving } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";

/** A plan's monthly price with the yearly one under it, both read from the database. */
export function PlanPrice({ plan, locale, t }: { plan: Pick<PlanInfo, "code" | "prices">; locale: Locale; t: Dictionary }) {
  const month = planPrice(plan.prices, "month");
  const year = planPrice(plan.prices, "year");
  const p = t.business.plan;
  const f = t.founding.prices;
  const saving = yearlySaving(month?.amount_pence, year?.amount_pence);
  const main = month ? format(p.perMonth, { price: formatPence(month.amount_pence, locale) })
    : year ? format(p.perYear, { price: formatPence(year.amount_pence, locale) })
    : plan.code === "basic" ? p.free : f.onRequest;
  return (
    <div data-plan-price={plan.code}>
      <p className="text-2xl font-bold text-teal-700">{main}</p>
      {month && year && (
        <p className="text-sm text-slate-700">
          {format(f.or, { price: formatPence(year.amount_pence, locale) })}
          {saving > 0 && <span className="mt-1 block w-fit rounded bg-sun-300 px-1.5 py-0.5 text-xs font-semibold text-sea-900">{format(f.save, { price: formatPence(saving, locale) })}</span>}
        </p>
      )}
    </div>
  );
}
