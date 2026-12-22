import { contentPhotoSrc, contentPhotoSrcSet, type ContentPhoto } from "@/lib/content-photos";
import type { Dictionary } from "@/lib/i18n";

/** The photo itself. Always show PhotoCreditLine with it: the licences require it. */
export function PhotoImage({ photo, alt, sizes, eager = false, className = "object-cover" }: {
  photo: ContentPhoto; alt: string; sizes: string; eager?: boolean; className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static export: images are pre-sized files
    <img src={contentPhotoSrc(photo, photo.widths[0])} srcSet={contentPhotoSrcSet(photo)} sizes={sizes} alt={alt}
      loading={eager ? "eager" : "lazy"} decoding="async" className={`h-full w-full ${className}`} style={{ objectPosition: photo.position }} data-photo={photo.key} />
  );
}

export function PhotoCreditLine({ photo, t, className = "" }: { photo: ContentPhoto; t: Dictionary; className?: string }) {
  return (
    <span className={className}>
      {t.photos.photo}:{" "}
      <a className="underline" href={photo.sourceUrl} target="_blank" rel="noopener noreferrer">{photo.author}</a>
      {" · "}
      <a className="underline" href={photo.licenseUrl} target="_blank" rel="license noopener noreferrer">{photo.license}</a>
    </span>
  );
}

/** Top of a card. `label` says what the photo is when it isn't of the thing itself. */
export function CardPhoto({ photo, label }: { photo: ContentPhoto; label?: string }) {
  return (
    <span className="relative block aspect-[16/10] overflow-hidden rounded-t-xl bg-sea-100">
      <PhotoImage photo={photo} alt="" sizes="(min-width: 1024px) 24rem, (min-width: 640px) 50vw, 100vw" />
      {label && <PhotoLabel>{label}</PhotoLabel>}
    </span>
  );
}

function PhotoLabel({ children }: { children: string }) {
  return <span className="absolute bottom-2 left-2 rounded bg-sea-900/85 px-2 py-0.5 text-xs font-semibold text-white" data-photo-label>{children}</span>;
}

/** A stand-in photo with its label. Show PhotoCreditLine beside it, outside any link that wraps the photo. */
export function IllustrativePhoto({ photo, t, className, sizes, eager }: {
  photo: ContentPhoto; t: Dictionary; className: string; sizes: string; eager?: boolean;
}) {
  return (
    <span className={`relative block overflow-hidden bg-sea-100 ${className}`}>
      <PhotoImage photo={photo} alt="" sizes={sizes} eager={eager} />
      <PhotoLabel>{t.photos.illustrative}</PhotoLabel>
    </span>
  );
}

/** The large photo on a place or community page, with its caption and credit underneath. */
export function PhotoFigure({ photo, alt, caption, t }: { photo: ContentPhoto; alt: string; caption?: string; t: Dictionary }) {
  // Upright photos are shown whole, so a tall subject isn't cropped away.
  const upright = photo.ratio < 1.15;
  return (
    <figure className="overflow-hidden rounded-xl bg-white shadow-sm">
      <div className="aspect-[4/3] bg-sea-100 sm:aspect-[2/1]">
        <PhotoImage photo={photo} alt={alt} sizes="(min-width: 1152px) 70rem, 100vw" eager className={upright ? "object-contain" : "object-cover"} />
      </div>
      <figcaption className="flex flex-wrap gap-x-3 px-4 py-2 text-xs text-slate-600">
        {caption && <span className="font-semibold">{caption}</span>}
        <PhotoCreditLine photo={photo} t={t} />
      </figcaption>
    </figure>
  );
}
