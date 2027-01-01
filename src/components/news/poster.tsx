import type { SupabaseClient } from "@supabase/supabase-js";
import { smallPoster } from "@/lib/events";
import { cleanImage } from "@/lib/images";
import { imageProblem } from "@/lib/marketplace/model";

/** Pictures on events, open to everyone. */
export const EVENT_POSTERS_BUCKET = "event-posters";
/** Pictures organisers have sent that nobody has approved yet. Private. */
export const EVENT_PICTURES_BUCKET = "event-pictures";

const smallSide = 480;

export function posterUrl(supabase: SupabaseClient, path: string): string {
  return supabase.storage.from(EVENT_POSTERS_BUCKET).getPublicUrl(path).data.publicUrl;
}

export const posterFiles = (path: string) => [path, smallPoster(path)];

export type PictureProblem = "badFile" | "tooBig" | "uploadFailed";
type Stored = { path: string; problem?: undefined } | { path?: undefined; problem: PictureProblem };

/** Puts a clean copy of a picture on the public side, with a small one for lists. */
export async function storePoster(supabase: SupabaseClient, eventId: string, file: File): Promise<Stored> {
  const full = await cleanImage(file, { jpeg: true });
  const small = await cleanImage(file, { jpeg: true, max: smallSide });
  if (!full || !small) return { problem: "badFile" };
  if (imageProblem(full)) return { problem: "tooBig" };
  const bucket = supabase.storage.from(EVENT_POSTERS_BUCKET);
  const path = `${eventId}/${crypto.randomUUID()}.jpg`;
  for (const [to, body] of [[path, full], [smallPoster(path), small]] as const) {
    if ((await bucket.upload(to, body, { contentType: body.type, upsert: false })).error) {
      await bucket.remove(posterFiles(path));
      return { problem: "uploadFailed" };
    }
  }
  return { path };
}

/** Sends an organiser's picture to wait for approval. Returns what went wrong, or null. */
export async function sendPicture(supabase: SupabaseClient, uid: string, eventId: string, file: File, credit: string): Promise<PictureProblem | null> {
  const clean = await cleanImage(file, { jpeg: true });
  if (!clean) return "badFile";
  if (imageProblem(clean)) return "tooBig";
  const bucket = supabase.storage.from(EVENT_PICTURES_BUCKET);
  const path = `${uid}/${crypto.randomUUID()}.jpg`;
  if ((await bucket.upload(path, clean, { contentType: clean.type, upsert: false })).error) return "uploadFailed";
  const { data: old, error } = await supabase.rpc("event_picture_submit", { p_event: eventId, p_path: path, p_rights: true, p_credit: credit });
  if (error) {
    await bucket.remove([path]);
    return "uploadFailed";
  }
  if (old) await bucket.remove([old as string]);
  return null;
}
