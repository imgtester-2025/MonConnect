"use client";

import { useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { formatDay } from "@/components/marketplace/shared";
import { arrivesNextDay, ferryDirections, hhmm, holyheadNow, recentlyChecked, sailingsOn, type FerryOperator, type FerrySailing } from "@/lib/ferries";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

/** Scheduled Holyhead ferries, never presented as live, beside each operator's own live updates page. */
export function FerryTimes({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const f = t.travel.ferries;
  const [operators, setOperators] = useState<FerryOperator[] | null>(null);
  const [sailings, setSailings] = useState<FerrySailing[]>([]);
  const [failed, setFailed] = useState(false);
  const [maxDays, setMaxDays] = useState(45);
  const [now, setNow] = useState(() => holyheadNow(new Date()));
  const [picked, setPicked] = useState("");

  useEffect(() => {
    void Promise.all([
      supabase.from("transport_operators").select("id, name, name_cy, website, status_url").eq("mode", "ferry").eq("active", true).order("name"),
      supabase.from("ferry_sailings").select("id, operator_id, direction, departs, arrives, first_date, last_date, checked_on"),
      supabase.from("site_settings").select("value").eq("key", "travel.ferry_check_days").maybeSingle(),
    ]).then(([o, s, setting]) => {
      setFailed(Boolean(o.error || s.error));
      setOperators((o.data ?? []) as FerryOperator[]);
      setSailings((s.data ?? []) as FerrySailing[]);
      if (setting.data) setMaxDays(Number(setting.data.value) || 45);
    });
    const timer = setInterval(() => setNow(holyheadNow(new Date())), 30_000);
    return () => clearInterval(timer);
  }, [supabase]);

  const date = picked && picked >= now.date ? picked : now.date;
  const name = (o: FerryOperator) => (locale === "cy" && o.name_cy) || o.name;
  return (
    <section id="ferries" className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6" aria-labelledby="ferries-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="ferries-heading" className="text-xl font-bold text-sea-900">{f.title}</h2>
          <p className="mt-1 text-slate-700">{f.intro}</p>
        </div>
        <label className="block text-sm font-medium" htmlFor="ferry-date">
          {f.date}
          <input id="ferry-date" type="date" className={inputClass} min={now.date} value={date} onChange={(e) => setPicked(e.target.value)} />
        </label>
      </div>
      {operators === null ? <p className="mt-3 text-slate-600">{t.travel.loading}</p> : failed ? (
        <p className="mt-3 font-semibold text-alert-700" data-ferries="failed">{f.failed}</p>
      ) : (
        <div className="mt-4 divide-y divide-slate-200">
          {operators.map((o) => {
            const own = sailings.filter((s) => s.operator_id === o.id);
            const current = own.filter((s) => recentlyChecked(s, now.date, maxDays));
            const checked = current.map((s) => s.checked_on).sort()[0];
            const link = o.status_url ?? o.website;
            return (
              <div key={o.id} className="py-5 first:pt-0 last:pb-0" data-ferry-operator={o.name}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-lg font-bold text-sea-900">{name(o)}</h3>
                  {link && (
                    <a href={link} target="_blank" rel="noopener noreferrer" className="rounded-md bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800">
                      {format(o.status_url ? f.liveLink : f.siteLink, { operator: name(o) })}<span className="sr-only"> {f.newTab}</span>
                    </a>
                  )}
                </div>
                {current.length === 0 ? (
                  <p className="mt-2 text-slate-700" data-ferry-times="none">{format(own.length ? f.outOfDate : f.notHeld, { operator: name(o) })}</p>
                ) : (
                  <>
                    <p className="mt-2 text-sm text-slate-600">
                      <span className="mr-2 rounded bg-slate-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.scheduled}</span>
                      {format(f.checked, { date: formatDay(checked!, locale) })}
                    </p>
                    <div className="mt-3 grid gap-5 sm:grid-cols-2">
                      {ferryDirections.map((d) => {
                        const list = sailingsOn(current, d, date);
                        const next = date === now.date ? list.find((s) => hhmm(s.departs) >= now.time) : undefined;
                        return (
                          <div key={d}>
                            <h4 className="font-semibold text-sea-900">{f.directions[d]}</h4>
                            {list.length === 0 ? <p className="mt-1 text-slate-700" data-ferry-none>{f.noneOnDate}</p> : (
                              <ul className="mt-1 divide-y divide-slate-100">
                                {list.map((s) => {
                                  const passed = date === now.date && hhmm(s.departs) < now.time;
                                  return (
                                    <li key={s.id} className="flex items-baseline gap-3 py-2" data-sailing={hhmm(s.departs)}>
                                      <span className={`text-lg font-bold tabular-nums ${passed ? "text-slate-500" : "text-sea-900"}`}>{hhmm(s.departs)}</span>
                                      <span className="text-sm text-slate-600">{format(arrivesNextDay(s) ? f.arrivesNextDay : f.arrives, { time: hhmm(s.arrives) })}</span>
                                      {s === next && <span className="ml-auto rounded bg-sun-400 px-1.5 py-0.5 text-xs font-semibold text-sea-950">{f.next}</span>}
                                      {passed && <span className="ml-auto text-xs text-slate-500">{f.earlier}</span>}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-sm text-slate-600">{f.note}</p>
    </section>
  );
}
