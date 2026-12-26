"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useNoIndex } from "@/components/use-page-meta";
import { inviteParam, inviteToken } from "@/lib/invitations";
import { getSupabase } from "@/lib/supabase/client";

// Kept for the visit, so changing language or looking round first doesn't lose it.
const KEY = "mc-invite";

export type Invitation =
  | { status: "loading" | "none" | "invalid" | "error" }
  | { status: "ok"; token: string; label: string | null };

/** Needs a Suspense boundary above it. The invitation in the page's address, checked with the database, which checks it again when the account is made. */
export function useInvitation(): Invitation {
  const search = useSearchParams().toString();
  useNoIndex(new URLSearchParams(search).has(inviteParam));
  const [invitation, setInvitation] = useState<Invitation>({ status: "loading" });
  useEffect(() => {
    const supabase = getSupabase();
    const kept = window.sessionStorage.getItem(KEY);
    const inLink = new URLSearchParams(search).has(inviteParam);
    if (!supabase || (!inLink && !kept)) return setInvitation({ status: "none" });
    const token = inLink ? inviteToken(search) : kept;
    if (!token) return setInvitation({ status: "invalid" });
    let current = true;
    void supabase.rpc("invitation_check", { p_token: token }).then(({ data, error }) => {
      if (!current) return;
      const found = data as { ok: boolean; label?: string | null } | null;
      if (found?.ok) window.sessionStorage.setItem(KEY, token);
      else if (found) window.sessionStorage.removeItem(KEY);
      // A kept invitation that has since been used is simply forgotten.
      if (found && !found.ok && !inLink) return setInvitation({ status: "none" });
      setInvitation(error || !found ? { status: "error" } : found.ok ? { status: "ok", token, label: found.label ?? null } : { status: "invalid" });
    });
    return () => {
      current = false;
    };
  }, [search]);
  return invitation;
}
