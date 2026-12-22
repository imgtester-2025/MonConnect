export function Sections({ sections }: { sections: Record<string, { title: string; points: string[] }> }) {
  return Object.entries(sections).map(([key, section]) => (
    <section key={key} id={key} className="mt-6">
      <h2 className="text-xl font-bold text-sea-900">{section.title}</h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-6 text-slate-800">
        {section.points.map((p) => <li key={p}>{p}</li>)}
      </ul>
    </section>
  ));
}
