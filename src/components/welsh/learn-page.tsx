import Link from "next/link";
import { WelshResources } from "@/components/welsh/resources";
import type { Dictionary, Locale } from "@/lib/i18n";
import { learnKinds, nameWords, phrases } from "@/lib/learn-welsh";
import { href } from "@/lib/routes";

type Props = { locale: Locale; t: Dictionary };
export const goButton = "inline-flex min-h-11 items-center rounded-full bg-teal-700 px-5 py-2 font-bold text-white hover:bg-sea-900";

export function LearnWelsh({ locale, t }: Props) {
  const w = t.welsh;
  return (
    <div className="space-y-14">
      <nav aria-label={w.jump}>
        <ul className="flex flex-wrap gap-2">
          {([["start", w.start.title], ["courses", w.resources.title], ["words", w.words.title]] as const).map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex min-h-11 items-center rounded-full bg-white px-4 py-2 font-semibold text-sea-900 ring-1 ring-slate-300 hover:bg-sea-100">{label}</a></li>
          ))}
        </ul>
      </nav>

      <section id="start" aria-labelledby="start-heading" className="scroll-mt-24">
        <h2 id="start-heading" className="text-3xl text-sea-900 sm:text-4xl">{w.start.title}</h2>
        <p className="mt-2 max-w-2xl text-lg text-slate-700">{w.start.body}</p>
        <dl className="mt-5 grid gap-x-8 border-t border-sand-200 sm:grid-cols-2">
          {phrases.map((p) => (
            <div key={p.key} className="border-b border-sand-200 py-4">
              <dt className="font-display text-2xl font-semibold text-teal-700" lang="cy">{p.welsh}</dt>
              <dd className="text-lg text-sea-900">{w.start.items[p.key].meaning}</dd>
              <dd className="text-sm text-slate-600">{w.start.sound}: {w.start.items[p.key].say}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 max-w-2xl text-sm text-slate-600">{w.start.key}</p>
      </section>

      <section id="courses" aria-labelledby="courses-heading" className="scroll-mt-24">
        <h2 id="courses-heading" className="text-3xl text-sea-900 sm:text-4xl">{w.resources.title}</h2>
        <p className="mb-6 mt-2 max-w-2xl text-lg text-slate-700">{w.resources.body}</p>
        <WelshResources kinds={learnKinds} locale={locale} t={t} />
      </section>

      <section id="words" aria-labelledby="words-heading" className="scroll-mt-24 rounded-3xl bg-sea-900 p-6 text-white sm:p-10">
        <h2 id="words-heading" className="text-3xl text-white sm:text-4xl">{w.words.title}</h2>
        <p className="mt-2 max-w-2xl text-lg text-sea-100">{w.words.body}</p>
        <dl className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {nameWords.map((n) => (
            <div key={n.key}>
              <dt className="font-display text-2xl font-semibold text-sun-300" lang="cy">{n.word}</dt>
              <dd className="font-semibold">{w.words.items[n.key].meaning}</dd>
              <dd className="mt-1 text-sea-100"><span lang="cy" className="font-semibold text-white">{n.place}</span>: {w.words.items[n.key].example}</dd>
            </div>
          ))}
        </dl>
      </section>

      <aside className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-l-8 border-sun-300 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-2xl text-sea-900">{w.toStory.title}</h2>
          <p className="text-slate-700">{w.toStory.body}</p>
        </div>
        <Link href={href(locale, "story-of-welsh")} className={goButton}>{w.toStory.go}</Link>
      </aside>
    </div>
  );
}

/** The way in from the home page. */
export function LearnWelshBand({ locale, t }: Props) {
  const w = t.welsh;
  return (
    <section aria-labelledby="welsh-heading" className="grid items-center gap-6 rounded-3xl bg-mint-100 p-6 shadow-sm sm:p-10 lg:grid-cols-2" data-welsh-band>
      <div>
        <h2 id="welsh-heading" className="text-3xl text-sea-900 sm:text-4xl">{w.home.title}</h2>
        <p className="mt-2 text-lg text-slate-800">{w.home.body}</p>
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link href={href(locale, "learn-welsh")} className={goButton}>{w.home.go}</Link>
          <Link href={href(locale, "story-of-welsh")} className="font-bold text-teal-700 underline decoration-2 underline-offset-4 hover:text-sea-900">{w.home.story}</Link>
        </div>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {phrases.filter((p) => ["morning", "thanks", "cheers"].includes(p.key)).map((p) => (
          <div key={p.key} className="rounded-2xl bg-white p-4">
            <dt className="font-display text-xl font-semibold text-teal-700" lang="cy">{p.welsh}</dt>
            <dd className="text-sea-900">{w.start.items[p.key].meaning}</dd>
            <dd className="text-sm text-slate-600">{w.start.items[p.key].say}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
