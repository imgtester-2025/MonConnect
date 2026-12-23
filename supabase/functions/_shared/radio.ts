// What the community radio page shows, worked out from AzuraCast's public now-playing feed.
// Pure functions, shared by the radio-now Edge Function and the unit tests.
export interface Song {
  title: string;
  artist: string;
}
export interface RadioNow {
  /** unset: no station yet. unavailable: the station didn't answer. off_air: it answered, with nothing on. */
  status: "on_air" | "off_air" | "unavailable" | "unset";
  streamUrl: string | null;
  /** The presenter, during a live show. Empty when they gave no name. */
  live: string | null;
  now: Song | null;
  next: Song | null;
  recent: Song[];
}

export const silent = (status: RadioNow["status"]): RadioNow => ({ status, streamUrl: null, live: null, now: null, next: null, recent: [] });

/** The feed and the presenters' desk for a public page such as https://host/public/name. */
export function stationLinks(page: string | null | undefined): { feed: string; desk: string } | null {
  const m = /^(https:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?)\/public\/([a-zA-Z0-9_.-]+)$/.exec(page ?? "");
  return m && { feed: `${m[1]}/api/nowplaying/${m[2]}`, desk: `${m[1]}/public/${m[2]}/dj` };
}

/** Whether a browser can play the address: https, and the audio itself rather than a playlist or page. */
export const playable = (url: unknown): url is string =>
  typeof url === "string" && /^https:\/\/[^\s<>"@]+$/i.test(url) && !/\.(m3u8?|pls|asx|xspf|html?)([?#]|$)/i.test(url);

const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

function song(entry: unknown): Song | null {
  const s = obj(obj(entry).song);
  const title = text(s.title) || text(s.text);
  return title ? { title, artist: text(s.artist) } : null;
}

export function parseNowPlaying(feed: unknown, override: string | null): RadioNow {
  const f = obj(feed);
  const listen = obj(f.station).listen_url;
  if (!f.station) throw new Error("not a now-playing feed");
  const streamUrl = override ?? (playable(listen) ? listen : null);
  if (f.is_online !== true || !streamUrl) return silent("off_air");
  const live = obj(f.live);
  return {
    status: "on_air",
    streamUrl,
    live: live.is_live === true ? text(live.streamer_name) : null,
    now: song(f.now_playing),
    next: live.is_live === true ? null : song(f.playing_next),
    recent: (Array.isArray(f.song_history) ? f.song_history : []).map(song).filter((s): s is Song => s !== null).slice(0, 5),
  };
}
