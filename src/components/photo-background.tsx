import { Wave } from "@/components/wave";
import type { Locale } from "@/lib/i18n";
import { photos, photoSrc, type PhotoKey } from "@/lib/photos";

/**
 * Full-bleed photograph behind a page section, with a dark gradient so text on top
 * keeps WCAG AA contrast, and the photographer's credit and licence (required by the
 * Creative Commons licences these images use).
 */
export function PhotoBackground({
  photo,
  locale,
  priority = false,
  overlay = "strong",
  children,
  className = "",
  wave = false,
}: {
  photo: PhotoKey;
  locale: Locale;
  priority?: boolean;
  overlay?: "strong" | "soft";
  children: React.ReactNode;
  className?: string;
  /** Finish the section with the wave edge (the page colour below). */
  wave?: boolean;
}) {
  const p = photos[photo];
  return (
    <section className={`relative isolate overflow-hidden bg-sea-900 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static export: images are pre-sized files */}
      <img
        src={photoSrc(photo, 1920)}
        srcSet={`${photoSrc(photo, 960)} 960w, ${photoSrc(photo, 1920)} 1920w`}
        sizes="100vw"
        alt=""
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        className="absolute inset-0 -z-20 h-full w-full object-cover"
        style={{ objectPosition: p.position }}
      />
      <div
        aria-hidden="true"
        className={`absolute inset-0 -z-10 ${
          overlay === "strong"
            ? "bg-gradient-to-r from-sea-950/85 via-sea-950/60 to-sea-950/25"
            : "bg-gradient-to-b from-sea-950/50 via-sea-950/20 to-sea-950/60"
        }`}
      />
      {children}
      <PhotoCredit photo={photo} locale={locale} top={wave} />
      {wave && <Wave className="absolute inset-x-0 -bottom-px z-0" />}
    </section>
  );
}

export function PhotoCredit({ photo, locale, top = false }: { photo: PhotoKey; locale: Locale; top?: boolean }) {
  const p = photos[photo];
  const label = locale === "cy" ? "Llun" : "Photo";
  return (
    <p className={`absolute ${top ? "top-2" : "bottom-1.5"} right-2 z-10 max-w-[90%] truncate rounded bg-sea-950/60 px-2 py-0.5 text-[11px] text-white/90`}>
      {label}: {p.place[locale]} ·{" "}
      <a className="underline hover:text-white" href={p.sourceUrl} rel="noopener" target="_blank">
        {p.author}
      </a>{" "}
      ·{" "}
      <a className="underline hover:text-white" href={p.licenseUrl} rel="license noopener" target="_blank">
        {p.license}
      </a>
    </p>
  );
}
