"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import type { PassCatalogue } from "@/lib/pass";

/** Loads the card options, designs and ordering state; null while loading, "error" if unreachable. */
export function usePassCatalogue(supabase: SupabaseClient | null): PassCatalogue | null | "error" {
  const [catalogue, setCatalogue] = useState<PassCatalogue | null | "error">(supabase ? null : "error");
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.rpc("pass_catalogue").then(({ data, error }) => {
      if (active) setCatalogue(error || !data ? "error" : (data as PassCatalogue));
    });
    return () => {
      active = false;
    };
  }, [supabase]);
  return catalogue;
}
