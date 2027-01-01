import { TICK, type PriceTable } from "@/lib/business/price-tables";
import { format, type Dictionary } from "@/lib/i18n";

/** Packages across the top, what each includes down the side. On a phone the names stay put while the packages scroll. */
export function PriceTableView({ table, t, onAsk }: { table: PriceTable; t: Dictionary; onAsk?: (name: string) => void }) {
  const s = t.business.priceTables;
  const title = table.title ?? s.heading;
  const side = "sticky left-0 z-10 w-36 min-w-36 bg-white py-2 pr-3 text-left align-top break-words sm:w-auto sm:min-w-44";
  return (
    <section className="rounded-xl bg-white p-5 shadow-sm" data-price-table>
      <h2 className="break-words text-xl font-bold text-sea-900">{title}</h2>
      <div role="region" aria-label={title} tabIndex={0} className="relative mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-300">
              <td className={side} />
              {table.columns.map((c, i) => <th key={i} scope="col" className="min-w-20 max-w-40 break-words px-2 py-2 text-left align-bottom text-base font-bold text-sea-900">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, n) => (
              <tr key={n} className="border-b border-slate-200">
                <th scope="row" className={`${side} ${r.strong ? "font-bold text-sea-900" : "font-normal text-slate-800"}`}>{r.label}</th>
                {r.cells.map((c, i) => (
                  <td key={i} className={`min-w-20 max-w-40 break-words px-2 py-2 align-top ${r.strong ? "font-bold text-sea-900" : "text-slate-800"}`}>
                    {c === TICK ? <><span aria-hidden="true" className="font-bold text-teal-700">{TICK}</span><span className="sr-only">{s.included}</span></>
                      : c || <><span aria-hidden="true" className="text-slate-500">–</span><span className="sr-only">{s.notIncluded}</span></>}
                  </td>
                ))}
              </tr>
            ))}
            {onAsk && (
              <tr>
                <td className={side} />
                {table.columns.map((c, i) => (
                  <td key={i} className="px-2 py-2">
                    <button type="button" className="font-semibold text-teal-700 underline" aria-label={format(t.business.tailored.askAbout, { name: c })}
                      onClick={() => onAsk(table.title ? `${table.title}, ${c}` : c)}>{s.ask}</button>
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {table.note && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-700">{table.note}</p>}
    </section>
  );
}
