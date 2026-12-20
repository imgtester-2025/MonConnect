import { PhotoBackground } from "@/components/photo-background";
import type { Locale } from "@/lib/i18n";
import type { PhotoKey } from "@/lib/photos";

/** A page whose content sits on a white panel over a full-page photograph. */
export function PhotoPanelPage({
  photo,
  locale,
  title,
  width = "max-w-md",
  children,
}: {
  photo: PhotoKey;
  locale: Locale;
  title: string;
  width?: string;
  children: React.ReactNode;
}) {
  return (
    <PhotoBackground photo={photo} locale={locale} priority overlay="soft" className="min-h-[calc(100vh-12rem)]">
      <div className="px-4 py-12 sm:py-16">
        <div className={`mx-auto ${width} rounded-xl bg-white/95 p-6 shadow-xl backdrop-blur sm:p-8`}>
          <h1 className="text-3xl font-bold text-sea-900">{title}</h1>
          {children}
        </div>
      </div>
    </PhotoBackground>
  );
}
