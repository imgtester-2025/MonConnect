"use client";

import Link from "next/link";
import { useState } from "react";
import { Notice } from "@/components/auth/field";
import { PlayButton } from "@/components/radio/play-button";
import { usePlayer } from "@/components/radio/player";
import { useRadioNow } from "@/components/radio/use-radio-now";
import { useSiteState } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import type { RadioNow, Song } from "../../../supabase/functions/_shared/radio";

const SongLine = ({ song }: { song: Song }) => (
  <><span className="block font-semibold">{song.title}</span>{song.artist && <span className="block text-sm">{song.artist}</span>}</>
);

export function RadioPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const r = t.radio;
  const site = useSiteState();
  const player = usePlayer();
  const now = useRadioNow(site.radio);
  // One missed answer mustn't take the player away from someone who is listening.
  const [stream, setStream] = useState<string | null>(null);
  if (now?.streamUrl && now.streamUrl !== stream) setStream(now.streamUrl);

  if (!site.radio) {
    return site.status === "loading" ? <p className="text-slate-600">{r.loading}</p> : <Notice tone="info">{r.off}</Notice>;
  }
  const url = now?.streamUrl ?? (player.url === stream && player.status !== "stopped" ? stream : null);
  const status = url && player.url === url ? player.status : "stopped";

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="station" data-radio-page={now?.status ?? "loading"} className="rounded-3xl bg-sea-900 p-6 text-white shadow-sm sm:p-10">
          <div className="flex items-center gap-5 sm:gap-8">
            {url && <PlayButton url={url} station={r.stationName} t={t} className="h-20 w-20 sm:h-28 sm:w-28" />}
            <div className="min-w-0">
              <h2 id="station" className="text-3xl text-white sm:text-5xl">{r.stationName}</h2>
              <p role="status" className="mt-1 text-lg text-sea-100">{url ? r.status[status] : now ? r.offAir : r.loading}</p>
            </div>
          </div>
          {now?.status === "on_air" && <OnNow now={now} t={t} />}
        </section>
        <section aria-labelledby="recent" className="rounded-3xl border-t-8 border-mint-300 bg-white p-6 shadow-sm">
          <h2 id="recent" className="text-2xl text-sea-900">{r.recent}</h2>
          {now?.recent.length ? (
            <ul className="mt-2 divide-y divide-slate-100">{now.recent.map((s, i) => <li key={i} className="py-2"><SongLine song={s} /></li>)}</ul>
          ) : <p className="mt-2 text-slate-600">{r.noRecent}</p>}
        </section>
      </div>
      <section aria-labelledby="send-music" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-3xl bg-sun-400 p-6 text-sea-900 shadow-sm sm:p-10">
        <div className="max-w-2xl">
          <h2 id="send-music" className="text-3xl">{r.send.title}</h2>
          <p className="mt-2 text-lg">{r.send.intro}</p>
        </div>
        <Link href={href(locale, "radio/send")} className="rounded-full bg-sea-900 px-6 py-3 text-lg font-bold text-white shadow hover:bg-teal-700">{r.send.cta}</Link>
      </section>
    </div>
  );
}

function OnNow({ now, t }: { now: RadioNow; t: Dictionary }) {
  const r = t.radio;
  return (
    <dl className="mt-8 grid gap-5 sm:grid-cols-2" aria-live="polite">
      {now.live !== null && (
        <div className="sm:col-span-2">
          <dt className="sr-only">{r.live}</dt>
          <dd><span className="mr-2 rounded-full bg-coral-500 px-3 py-1 text-sm font-bold text-sea-950">{r.live}</span>{now.live && <span className="text-lg font-semibold">{format(r.liveWith, { name: now.live })}</span>}</dd>
        </div>
      )}
      {now.now && <div><dt className="text-sm text-sea-100">{r.now}</dt><dd className="text-xl"><SongLine song={now.now} /></dd></div>}
      {now.next && <div><dt className="text-sm text-sea-100">{r.next}</dt><dd><SongLine song={now.next} /></dd></div>}
    </dl>
  );
}
