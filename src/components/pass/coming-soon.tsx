import Link from "next/link";
import { PassCard } from "@/components/pass/pass-card";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

export function ComingSoonBadge({ t }: { t: Dictionary }) {
  return <span className="inline-block rounded-full bg-sea-900 px-4 py-1 font-display text-base font-semibold text-white" data-puffin-coming-soon>{t.pass.soon.badge}</span>;
}

/** The sample card used wherever the Puffin Card is introduced. */
export function SampleCard({ locale, t, className }: { locale: Locale; t: Dictionary; className: string }) {
  return (
    <PassCard design="clifftop" name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
      label={format(t.pass.cardLabel, { design: locale === "cy" ? "Pen y clogwyn" : "Clifftop", name: t.pass.sampleName })} className={className} />
  );
}

/** The public Puffin Card page while the card is announced but not open. Nothing here can be ordered. */
export function PassComingSoon({ locale, t }: { locale: Locale; t: Dictionary }) {
  const s = t.pass.soon;
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_minmax(0,26rem)] lg:items-center">
      <div>
        <ComingSoonBadge t={t} />
        <h2 className="mt-4 text-2xl font-bold text-sea-900">{s.title}</h2>
        <ul className="mt-4 list-disc space-y-2 pl-6 text-lg text-slate-700">
          {s.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <h2 className="mt-8 text-xl font-bold text-sea-900">{s.businessTitle}</h2>
        <p className="mt-2 text-slate-700">{s.businessBody}</p>
        <p className="mt-2"><Link className="font-semibold text-teal-700 underline" href={href(locale, "account/business")}>{s.businessCta}</Link></p>
      </div>
      <SampleCard locale={locale} t={t} className="w-full drop-shadow-xl" />
    </div>
  );
}
