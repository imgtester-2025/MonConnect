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

/** Top of a card: the photo, or a plain coloured tile with a symbol when there's no photo of this place. */
export function CardPhoto({ photo, symbol }: { photo: ContentPhoto | null; symbol: string }) {
  return (
    <span className={`block overflow-hidden rounded-t-xl bg-sea-100 ${photo ? "aspect-[16/10]" : "h-20 sm:aspect-[16/10] sm:h-auto"}`}>
      {photo ? <PhotoImage photo={photo} alt="" sizes="(min-width: 1024px) 24rem, (min-width: 640px) 50vw, 100vw" /> : (
        <span aria-hidden="true" className="flex h-full items-center justify-center bg-gradient-to-br from-sea-100 to-mint-300 text-4xl sm:text-6xl">{symbol}</span>
      )}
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
