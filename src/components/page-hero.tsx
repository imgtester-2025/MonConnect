import { PhotoBackground } from "@/components/photo-background";
import type { Locale } from "@/lib/i18n";
import type { PhotoKey } from "@/lib/photos";

/** The top of every section page: a clear photograph with the title along the shoreline. */
export function PageHero({ photo, locale, title, subtitle, intro, children }: {
  photo: PhotoKey; locale: Locale; title: string; subtitle?: React.ReactNode; intro: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <PhotoBackground photo={photo} locale={locale} priority wave overlay="scene">
      <div className="mx-auto flex min-h-[22rem] max-w-6xl flex-col justify-end px-4 pb-16 pt-24 sm:min-h-[28rem] sm:pb-24">
        <h1 className="max-w-4xl text-5xl text-white drop-shadow-md sm:text-7xl">{title}</h1>
        {subtitle && <p className="mt-1 font-display text-2xl font-semibold text-sun-300 drop-shadow">{subtitle}</p>}
        <p className="mt-3 max-w-2xl text-lg text-white drop-shadow">{intro}</p>
        {children && <div className="mt-5">{children}</div>}
      </div>
    </PhotoBackground>
  );
}
