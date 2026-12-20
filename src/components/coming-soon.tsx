import { PhotoBackground } from "@/components/photo-background";
import type { Dictionary, Locale } from "@/lib/i18n";
import { format } from "@/lib/i18n";
import type { PhotoKey } from "@/lib/photos";

/**
 * Honest status for a section that isn't built yet, over a photograph of the island.
 * It never shows sample results or pretends the feature works (spec §13.2).
 */
export function ComingSoon({
  t,
  locale,
  title,
  body,
  phase,
  photo,
}: {
  t: Dictionary;
  locale: Locale;
  title: string;
  body: string;
  phase: number;
  photo: PhotoKey;
}) {
  return (
    <PhotoBackground photo={photo} locale={locale} priority className="min-h-[calc(100vh-12rem)]">
      <div className="mx-auto flex max-w-6xl flex-col justify-center px-4 py-20 sm:py-28">
        <h1 className="max-w-2xl text-4xl font-bold text-white drop-shadow sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-lg text-sea-50 drop-shadow">{body}</p>
        <div className="mt-10 max-w-xl rounded-xl bg-white/95 p-6 shadow-xl backdrop-blur">
          <p className="font-semibold text-sea-900">{t.status.noDataYet}</p>
          <p className="mt-1 text-slate-700">{format(t.status.comingInPhase, { phase })}</p>
        </div>
      </div>
    </PhotoBackground>
  );
}
