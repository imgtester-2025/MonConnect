import Link from "next/link";
import { goButton } from "@/components/welsh/learn-page";
import { WelshResources } from "@/components/welsh/resources";
import { StoryTimeline } from "@/components/welsh/timeline";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { languageStory, storyChecked, walesStory } from "@/lib/learn-welsh";
import { href } from "@/lib/routes";

const historyKinds = ["history"] as const;
type Entry = { key: string; source: { name: string; url: string }; when: string; title: string; body: string };

/** The same moments as plain text, for reading straight through, printing and search engines. */
function StoryList({ title, entries, checked, t }: { title: string; entries: Entry[]; checked: string; t: Dictionary }) {
  return (
    <section className="mt-6">
      <h3 className="text-2xl text-sea-900">{title}</h3>
      <ol className="mt-3 max-w-prose space-y-5">
        {entries.map((e) => (
          <li key={e.key} data-story-entry>
            <p className="font-display text-lg font-semibold text-teal-700">{e.when}</p>
            <h4 className="text-lg font-bold text-sea-900">{e.title}</h4>
            <p className="text-slate-800">{e.body}</p>
            <p className="mt-1 text-xs text-slate-600">
              <a className="underline" href={e.source.url} target="_blank" rel="noopener noreferrer">{format(t.welsh.story.source, { source: e.source.name, date: checked })}</a>
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function StoryOfWelsh({ locale, t }: { locale: Locale; t: Dictionary }) {
  const s = t.welsh.story;
  const checked = new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium" }).format(new Date(storyChecked));
  return (
    <div className="space-y-10">
      <StoryTimeline t={t} checked={checked} />
      <details className="rounded-2xl bg-white p-5 shadow-sm">
        <summary className="cursor-pointer text-xl font-bold text-sea-900">{s.timeline.list}</summary>
        <StoryList title={s.languageTitle} entries={languageStory.map((e) => ({ ...e, ...s.language[e.key] }))} checked={checked} t={t} />
        <StoryList title={s.walesTitle} entries={walesStory.map((e) => ({ ...e, ...s.wales[e.key] }))} checked={checked} t={t} />
      </details>
      <WelshResources kinds={historyKinds} locale={locale} t={t} />
      <Link href={href(locale, "local-history")} className="inline-block font-semibold text-teal-700 underline">{s.toLocal}</Link>
      <aside className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-l-8 border-sun-300 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-2xl text-sea-900">{s.toLearn}</h2>
          <p className="text-slate-700">{s.toLearnBody}</p>
        </div>
        <Link href={href(locale, "learn-welsh")} className={goButton}>{t.welsh.home.go}</Link>
      </aside>
    </div>
  );
}
