"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { Editor, orNull, text, today, type Field, type Row } from "@/components/admin/local-help";
import { resourceCosts, resourceKinds } from "@/lib/learn-welsh";

/** The links on the Learn Welsh and story pages. Row-level security limits the save to administrators. */
export function WelshResourcesAdmin() {
  const { supabase, t, locale } = useAdmin();
  const r = t.welsh.resources;
  const [records, setRecords] = useState<(Record<string, unknown> & { id: string; active: boolean; kind: (typeof resourceKinds)[number] })[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from("welsh_resources").select("*").order("sort_order");
    setRecords((data ?? []) as typeof records);
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);

  const fields = useMemo<Field[]>(() => [
    { key: "cost", label: "cost", options: resourceCosts.map((c) => [c, r.costs[c]]) },
    { key: "name_en", label: "nameEn", required: true, max: 120 }, { key: "name_cy", label: "nameCy", required: true, max: 120 },
    { key: "about_en", label: "thereEn", required: true, max: 300 }, { key: "about_cy", label: "thereCy", required: true, max: 300 },
    { key: "url", label: "url", type: "url", required: true, max: 300 }, { key: "url_cy", label: "urlCy", type: "url", max: 300 },
    { key: "sort_order", label: "order", type: "number", required: true }, { key: "checked_at", label: "checkedOn", type: "date", required: true },
    { key: "show_until", label: "lastDay", type: "date" },
  ], [r]);
  const rows: Row[] = records.map((x) => ({
    id: x.id, active: x.active, label: `${r.kinds[x.kind]}: ${text(x[`name_${locale}`])}`,
    values: Object.fromEntries(["kind", ...fields.map((f) => f.key)].map((k) => [k, text(x[k])])),
  }));

  return (
    <Editor title={t.admin.history.welshTitle} intro={t.admin.history.welshIntro} rows={rows} fields={fields}
      blank={{ kind: "class", cost: "free", sort_order: "100", checked_at: today() }}
      pick={{ key: "kind", label: "group", options: resourceKinds.map((k) => [k, r.kinds[k]]) }}
      save={async (id, v, active) => {
        const row = { active, kind: v.kind, ...Object.fromEntries(fields.map((f) => [f.key, orNull(v[f.key])])), sort_order: Math.round(Number(v.sort_order)) };
        const { error } = id ? await supabase.from("welsh_resources").update(row).eq("id", id) : await supabase.from("welsh_resources").insert(row);
        if (!error) await load();
        return { error };
      }} />
  );
}
