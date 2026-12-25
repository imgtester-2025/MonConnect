"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { Editor, orNull, text, today, type Field, type Row } from "@/components/admin/local-help";
import { localName, type Named } from "@/components/marketplace/shared";

const ISLAND = "island";

const entryFields: Field[] = [
  { key: "when_en", label: "whenEn", required: true, max: 60 }, { key: "when_cy", label: "whenCy", required: true, max: 60 },
  { key: "title_en", label: "titleEn", required: true, max: 120 }, { key: "title_cy", label: "titleCy", required: true, max: 120 },
  { key: "body_en", label: "bodyEn", type: "textarea", required: true, max: 600 }, { key: "body_cy", label: "bodyCy", type: "textarea", required: true, max: 600 },
  { key: "source_name", label: "sourceName", required: true, max: 120 }, { key: "source_url", label: "source", type: "url", required: true, max: 300 },
  { key: "sort_order", label: "order", type: "number", required: true }, { key: "checked_at", label: "checkedOn", type: "date", required: true },
];
const linkFields: Field[] = [
  { key: "name_en", label: "nameEn", required: true, max: 120 }, { key: "name_cy", label: "nameCy", required: true, max: 120 },
  { key: "about_en", label: "thereEn", required: true, max: 300 }, { key: "about_cy", label: "thereCy", required: true, max: 300 },
  { key: "url", label: "url", type: "url", required: true, max: 300 }, { key: "url_cy", label: "urlCy", type: "url", max: 300 },
  { key: "sort_order", label: "order", type: "number", required: true }, { key: "checked_at", label: "checkedOn", type: "date", required: true },
];

/** One of the two history tables, edited through the shared form. */
function HistoryEditor({ table, fields, title, intro, island }: {
  table: "history_entries" | "history_links"; fields: Field[]; title: string; intro: string; island: boolean;
}) {
  const { supabase, t, locale } = useAdmin();
  const [communities, setCommunities] = useState<(Named & { id: string })[]>([]);
  const [records, setRecords] = useState<(Record<string, unknown> & { id: string; active: boolean; community_id: string | null })[]>([]);
  const load = useCallback(async () => {
    const [areas, items] = await Promise.all([
      supabase.from("communities").select("id, name_en, name_cy").eq("active", true).order("name_en"),
      supabase.from(table).select("*").order("sort_order"),
    ]);
    setCommunities((areas.data ?? []) as (Named & { id: string })[]);
    setRecords((items.data ?? []) as typeof records);
  }, [supabase, table]);
  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo<[string, string][]>(() => [
    ...(island ? [[ISLAND, t.admin.history.wholeIsland] as [string, string]] : []),
    ...communities.map((c) => [c.id, localName(c, locale)] as [string, string]),
  ], [communities, island, t, locale]);
  const rows = useMemo<Row[]>(() => {
    const names = new Map(options);
    const heading = `${island ? "name" : "title"}_${locale}`;
    return records.map((r) => {
      const area = r.community_id ?? ISLAND;
      return {
        id: r.id, active: r.active, label: `${names.get(area) ?? ""}: ${text(r[heading])}`,
        values: { community_id: area, ...Object.fromEntries(fields.map((f) => [f.key, text(r[f.key])])) },
      };
    }).sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [records, options, fields, island, locale]);

  // The form starts on the first option, so it needs the communities first.
  if (!communities.length) return null;
  return (
    <Editor title={title} intro={intro} rows={rows} fields={fields} blank={{ community_id: options[0][0], sort_order: "100", checked_at: today() }}
      pick={{ key: "community_id", label: "community", options }}
      save={async (id, v, active) => {
        const row = {
          active, community_id: v.community_id === ISLAND ? null : v.community_id,
          ...Object.fromEntries(fields.map((f) => [f.key, orNull(v[f.key])])), sort_order: Math.round(Number(v.sort_order)),
        };
        const { error } = id ? await supabase.from(table).update(row).eq("id", id) : await supabase.from(table).insert(row);
        if (!error) await load();
        return { error };
      }} />
  );
}

export function HistoryEntriesAdmin() {
  const { t } = useAdmin();
  return <HistoryEditor table="history_entries" fields={entryFields} title={t.admin.history.entriesTitle} intro={t.admin.history.entriesIntro} island={false} />;
}

export function HistoryLinksAdmin() {
  const { t } = useAdmin();
  return <HistoryEditor table="history_links" fields={linkFields} title={t.admin.history.linksTitle} intro={t.admin.history.linksIntro} island />;
}
