"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { PlayButton } from "@/components/radio/play-button";
import { stopRadio, usePlayer } from "@/components/radio/player";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** Stays at the foot of every page while the radio is on, so it can be stopped from anywhere. */
export function RadioBar({ locale, t }: { locale: Locale; t: Dictionary }) {
  const player = usePlayer();
  const pathname = usePathname() ?? "";
  const { status, radio } = useSiteState();
  const page = href(locale, "radio");
  const inAdmin = pathname.startsWith(href(locale, "admin"));
  // Switched off while someone is listening. Administrators can still test a stream in Admin.
  const closed = status === "ready" && !radio && !inAdmin;
  useEffect(() => {
    if (closed && player.status !== "stopped") stopRadio();
  }, [closed, player.status]);

  // The Radio page and Admin → Radio have the full player.
  if (closed || player.status === "stopped" || !player.url || pathname.startsWith(page) || pathname.startsWith(href(locale, "admin/radio"))) return null;
  return (
    <aside aria-label={t.radio.title} data-radio-bar className="sticky bottom-0 z-30 bg-sea-900 text-white shadow-[0_-4px_16px_rgb(0_0_0/0.25)]" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
        <PlayButton url={player.url} station={player.station} t={t} />
        <p className="min-w-0 flex-1">
          <Link href={page} className="block truncate font-display text-lg font-semibold hover:underline">{player.station}</Link>
          <span role="status" className="block text-sm text-sea-100">{t.radio.status[player.status]}</span>
        </p>
        {player.status === "failed" && (
          <button type="button" onClick={stopRadio} className="rounded-full px-3 py-2 text-sm font-semibold hover:bg-sea-800">{t.radio.close}</button>
        )}
      </div>
    </aside>
  );
}
