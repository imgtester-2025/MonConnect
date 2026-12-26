import type { Dictionary } from "@/lib/i18n";

export type ListOrMap = "list" | "map";

/** The choice between a section's list and its live map. */
export function ViewToggle({ view, onChange, t }: { view: ListOrMap; onChange: (v: ListOrMap) => void; t: Dictionary }) {
  return (
    <div role="group" aria-label={t.explore.map.view} className="inline-flex rounded-full bg-white p-1 shadow-sm ring-1 ring-slate-200">
      {(["list", "map"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)} data-view={v}
          className={`min-h-11 rounded-full px-5 font-semibold ${view === v ? "bg-sea-900 text-white" : "text-sea-900 hover:bg-sea-100"}`}>
          {v === "list" ? t.explore.map.list : t.liveMap.live}
        </button>
      ))}
    </div>
  );
}
