"use client";

import { useEffect, useState } from "react";
import type { Dictionary } from "@/lib/i18n";
import { VISIT_OPT_OUT_KEY } from "@/lib/visits";

/** Lets a visitor ask not to be counted, on the privacy page. */
export function VisitChoice({ t }: { t: Dictionary }) {
  const c = t.visitors.choice;
  const [off, setOff] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    try {
      setOff(window.localStorage.getItem(VISIT_OPT_OUT_KEY) === "1");
    } catch {
      setOff(false);
    }
  }, []);

  const change = (next: boolean) => {
    try {
      if (next) window.localStorage.setItem(VISIT_OPT_OUT_KEY, "1");
      else window.localStorage.removeItem(VISIT_OPT_OUT_KEY);
      setOff(next);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  return (
    <section id="counting" className="mt-6">
      <h2 className="text-xl font-bold text-sea-900">{c.title}</h2>
      <p className="mt-2 text-slate-800">{c.body}</p>
      <label className="mt-3 flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={off ?? false} disabled={off === null} onChange={(e) => change(e.target.checked)} />
        <span className="font-semibold">{c.label}</span>
      </label>
      {failed && <p role="alert" className="mt-2 text-sm text-alert-700">{c.failed}</p>}
    </section>
  );
}
