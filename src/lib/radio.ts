/** Community radio: the music people send in, and the station's settings (Admin → Radio). */
export const memberships = ["no", "yes", "unsure"] as const;
export type Membership = (typeof memberships)[number];
export type TrackStatus = "waiting" | "approved" | "rejected" | "withdrawn";
export const RADIO_BUCKET = "radio";

export interface RadioTrack {
  id: string;
  status: TrackStatus;
  title: string;
  artist: string;
  hometown: string | null;
  link: string | null;
  storage_path: string;
  strong_language: boolean;
  writers_prs: Membership;
  recording_ppl: Membership;
  permission_name: string;
  permission_text: string;
  permission_at: string;
  on_station: boolean;
  decision_reason: string | null;
}

export const maxAudioBytes = 20 * 1024 * 1024;
const extensions: Record<string, "mp3" | "m4a"> = {
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/m4a": "m4a",
};
export const audioExtension = (type: string) => extensions[type] ?? null;

export function audioProblem(file: { type: string; size: number }): "type" | "size" | null {
  if (!audioExtension(file.type)) return "type";
  return file.size > maxAudioBytes ? "size" : null;
}

/** Which licences a track needs before it can be approved. "Not sure" counts as a member. */
export function licencesNeeded(t: Pick<RadioTrack, "writers_prs" | "recording_ppl">): ("prs" | "ppl")[] {
  return [...(t.writers_prs === "no" ? [] : (["prs"] as const)), ...(t.recording_ppl === "no" ? [] : (["ppl"] as const))];
}

/** Administrators' lists. Anything still on the station without permission comes first. */
export function adminLists<T extends Pick<RadioTrack, "status" | "on_station">>(tracks: T[]) {
  return {
    takeOff: tracks.filter((t) => t.on_station && t.status !== "approved"),
    waiting: tracks.filter((t) => t.status === "waiting" && !t.on_station),
    toAdd: tracks.filter((t) => t.status === "approved" && !t.on_station),
    onStation: tracks.filter((t) => t.status === "approved" && t.on_station),
  };
}

/** A pasted public page address, tidied: no spaces, trailing slash or query. */
export const tidyStationPage = (value: string) => value.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
