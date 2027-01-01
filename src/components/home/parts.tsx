import Link from "next/link";
import type { ContentPhoto } from "@/lib/content-photos";
import type { Dictionary } from "@/lib/i18n";

/** Photos drift closer when their tile is hovered. */
export const zoom = "transition duration-500 group-hover:scale-105";

export function Heading({ id, title, body, link }: { id: string; title: string; body: React.ReactNode; link?: { href: string; label: string } }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
      <div>
        <h2 id={id} className="text-4xl text-sea-900 sm:text-5xl">{title}</h2>
        <p className="mt-2 max-w-xl text-lg text-slate-700">{body}</p>
      </div>
      {link && <Link href={link.href} className="font-bold text-teal-700 underline decoration-2 underline-offset-4 hover:text-sea-900">{link.label}</Link>}
    </div>
  );
}

/** Every photo in a section, credited together underneath it. */
export function Credits({ list, t }: { list: Pick<ContentPhoto, "author" | "license" | "licenseUrl" | "sourceUrl">[]; t: Dictionary }) {
  return (
    <p className="mt-3 text-xs text-slate-600">
      {t.home.photoCredits}:{" "}
      {list.map((p, i) => (
        <span key={p.sourceUrl}>
          {i > 0 && ", "}
          <a className="underline" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">{p.author}</a>{" "}
          (<a className="underline" href={p.licenseUrl} target="_blank" rel="license noopener noreferrer">{p.license}</a>)
        </span>
      ))}
    </p>
  );
}
