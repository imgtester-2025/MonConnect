import { CharityOnly, PuffinCardOnly } from "@/components/site-state";

interface Section {
  title: string;
  points: string[];
  /** Points that only apply while the Puffin Card is on. */
  cardPoints?: string[];
  /** Points that only apply while the charity section is on. */
  charityPoints?: string[];
}

export function Sections({ sections }: { sections: Record<string, Section> }) {
  return Object.entries(sections).map(([key, section]) => {
    const body = (
      <section key={key} id={key} className="mt-6">
        <h2 className="text-xl font-bold text-sea-900">{section.title}</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-6 text-slate-800">
          {section.points.map((p) => <li key={p}>{p}</li>)}
          {section.cardPoints && <PuffinCardOnly>{section.cardPoints.map((p) => <li key={p}>{p}</li>)}</PuffinCardOnly>}
          {section.charityPoints && <CharityOnly>{section.charityPoints.map((p) => <li key={p}>{p}</li>)}</CharityOnly>}
        </ul>
      </section>
    );
    if (key === "donations") return <CharityOnly key={key}>{body}</CharityOnly>;
    return key === "card" ? <PuffinCardOnly key={key}>{body}</PuffinCardOnly> : body;
  });
}
