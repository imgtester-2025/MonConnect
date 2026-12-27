import Link from "next/link";
import { goButton } from "@/components/welsh/learn-page";
import { WelshResources } from "@/components/welsh/resources";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { languageStory, storyChecked, walesStory } from "@/lib/learn-welsh";
import { href } from "@/lib/routes";

const historyKinds = ["history"] as const;
type Entry = { key: string; source: { name: string; url: string }; when: string; title: string; body: string };

function Timeline({ id, title, entries, locale, t }: { id: string; title: string; entries: Entry[]; locale: Locale; t: Dictionary }) {
  const checked = new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium" }).format(new Date(storyChecked));
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24">
      <h2 id={`${id}-heading`} className="text-3xl text-sea-900 sm:text-4xl">{title}</h2>
      <ol className="mt-5 space-y-4">
        {entries.map((e) => (
          <li key={e.key} className="rounded-xl bg-white p-5 shadow-sm sm:grid sm:grid-cols-[11rem_1fr] sm:gap-6" data-story-entry>
            <p className="font-display text-xl font-semibold text-teal-700">{e.when}</p>
            <div>
              <h3 className="text-xl font-bold text-sea-900">{e.title}</h3>
              <p className="mt-1 max-w-prose text-slate-800">{e.body}</p>
              <p className="mt-2 text-xs text-slate-600">
                <a className="underline" href={e.source.url} target="_blank" rel="noopener noreferrer">{format(t.welsh.story.source, { source: e.source.name, date: checked })}</a>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function StoryOfWelsh({ locale, t }: { locale: Locale; t: Dictionary }) {
  const s = t.welsh.story;
  return (
    <div className="space-y-14">
      <nav aria-label={t.welsh.jump}>
        <ul className="flex flex-wrap gap-2">
          {([["language", s.languageTitle], ["wales", s.walesTitle]] as const).map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex min-h-11 items-center rounded-full bg-white px-4 py-2 font-semibold text-sea-900 ring-1 ring-slate-300 hover:bg-sea-100">{label}</a></li>
          ))}
        </ul>
      </nav>
      <Timeline id="language" title={s.languageTitle} entries={languageStory.map((e) => ({ ...e, ...s.language[e.key] }))} locale={locale} t={t} />
      <Timeline id="wales" title={s.walesTitle} entries={walesStory.map((e) => ({ ...e, ...s.wales[e.key] }))} locale={locale} t={t} />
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
