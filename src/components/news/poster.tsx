import type { SupabaseClient } from "@supabase/supabase-js";

export const EVENT_POSTERS_BUCKET = "event-posters";

export function posterUrl(supabase: SupabaseClient, path: string): string {
  return supabase.storage.from(EVENT_POSTERS_BUCKET).getPublicUrl(path).data.publicUrl;
}
