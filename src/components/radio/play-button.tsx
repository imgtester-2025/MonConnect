"use client";

import { playRadio, stopRadio, usePlayer } from "@/components/radio/player";
import { format, type Dictionary } from "@/lib/i18n";

/** Starts and stops one stream. Shows a turning ring while it connects. */
export function PlayButton({ url, station, t, className = "h-12 w-12" }: { url: string; station: string; t: Dictionary; className?: string }) {
  const player = usePlayer();
  const mine = player.url === url;
  const on = mine && (player.status === "playing" || player.status === "connecting");
  return (
    <button
      type="button"
      onClick={() => (on ? stopRadio() : playRadio(url, station))}
      aria-label={format(on ? t.radio.stop : t.radio.play, { station })}
      data-radio-status={mine ? player.status : "stopped"}
      className={`relative grid shrink-0 place-items-center rounded-full bg-sun-400 text-sea-900 shadow-lg hover:bg-sun-300 ${className}`}
    >
      {mine && player.status === "connecting" && (
        <span aria-hidden="true" className="absolute inset-1 animate-spin rounded-full border-4 border-sea-900/20 border-t-sea-900 motion-reduce:animate-none" />
      )}
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="currentColor">
        <path d={on ? "M6.5 6h11a.5.5 0 01.5.5v11a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5v-11a.5.5 0 01.5-.5z" : "M8 5.2v13.6a.6.6 0 00.92.5l10.6-6.8a.6.6 0 000-1L8.92 4.7A.6.6 0 008 5.2z"} />
      </svg>
    </button>
  );
}
