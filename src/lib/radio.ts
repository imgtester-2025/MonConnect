/** The one station on the Radio page (radio_station table), edited in Admin → Radio. */
export interface RadioStation {
  name: string;
  about_en: string;
  about_cy: string;
  /** Direct https address of the live audio. Empty until the station has agreed to it. */
  stream_url: string | null;
  /** The station's own player, linked to when there is no stream or it can't be played. */
  listen_url: string | null;
  schedule_url: string | null;
  website: string | null;
  frequencies: string | null;
  telephone: string | null;
  email: string | null;
}

export const radioTextFields = ["name", "about_en", "about_cy", "frequencies", "telephone", "email"] as const;
export const radioLinkFields = ["stream_url", "listen_url", "schedule_url", "website"] as const;
export type RadioField = (typeof radioTextFields)[number] | (typeof radioLinkFields)[number];
export const radioColumns = [...radioTextFields, ...radioLinkFields].join(", ");

export type StreamProblem = "https" | "playlist";

/** Why an address can't be used as a stream, or null. The table has the same checks. */
export function streamProblem(address: string): StreamProblem | null {
  if (!/^https:\/\/[^\s<>"@]+$/i.test(address)) return "https";
  return /\.(m3u8?|pls|asx|xspf|html?)([?#]|$)/i.test(address) ? "playlist" : null;
}

/** Form values ready to save: trimmed, with empty optional boxes stored as null. */
export function stationToSave(draft: Record<RadioField, string>): RadioStation {
  const v = Object.fromEntries(Object.entries(draft).map(([k, x]) => [k, x.trim() || null])) as Record<RadioField, string | null>;
  return { ...v, name: v.name ?? "", about_en: v.about_en ?? "", about_cy: v.about_cy ?? "" };
}

export const draftOf = (s: RadioStation) =>
  Object.fromEntries([...radioTextFields, ...radioLinkFields].map((f) => [f, s[f] ?? ""])) as Record<RadioField, string>;
