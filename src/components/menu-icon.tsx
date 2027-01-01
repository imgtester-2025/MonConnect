import { IslandMark } from "@/components/magazine/island-mark";
import { menuIcons } from "@/lib/menu-icons";

/** A small drawn icon for a page in the main menu. A page without one gets an arrow. */
export function MenuIcon({ nav, small = false }: { nav: string; small?: boolean }) {
  if (nav === "islander") return <IslandMark className={`size-9 shrink-0 ${small ? "" : "lg:size-11"}`} />;
  return (
    <span className={`flex size-9 shrink-0 items-center justify-center rounded-full bg-sun-400 text-sea-900 ${small ? "" : "lg:size-11"}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-5 ${small ? "" : "lg:size-6"}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={menuIcons[nav] ?? "M5 12h14M13 6l6 6-6 6"} /></svg>
    </span>
  );
}
