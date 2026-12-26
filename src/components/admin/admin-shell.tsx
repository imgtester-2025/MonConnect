"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { MfaGate } from "@/components/admin/mfa-gate";
import { ADMIN_CHANGED } from "@/components/admin/ui";
import { Notice } from "@/components/auth/field";
import { useUnreadMessages } from "@/components/messages/use-unread";
import { isStaffRole, visibleSections, type AdminSection } from "@/lib/admin/access";
import { waitingBySection, waitingItems, type AdminCounts, type Waiting } from "@/lib/admin/dashboard";
import type { Role } from "@/lib/auth/permissions";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface AdminContextValue {
  supabase: SupabaseClient;
  userId: string;
  roles: Role[];
  isAdmin: boolean;
  t: Dictionary;
  locale: Locale;
  /** Dashboard numbers, shared with the menu. Null until they load. */
  counts: AdminCounts | null;
  countsError: unknown;
  waiting: Waiting[];
  reloadCounts: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin must be used inside AdminShell");
  return value;
}

type State =
  | { kind: "checking" }
  | { kind: "unconfigured" }
  | { kind: "signedOut" }
  | { kind: "denied" }
  | { kind: "needsMfa"; userId: string; roles: Role[] }
  | { kind: "ready"; userId: string; roles: Role[]; isMainAdmin: boolean };

// Kept between admin pages so the menu stays put while each page checks access again.
let lastReady: Extract<State, { kind: "ready" }> | null = null;
let lastCounts: AdminCounts | null = null;

/**
 * Wraps every admin page: confirms the visitor is signed in, holds a staff role and has
 * completed two-factor sign-in. This only decides what to show; the database refuses
 * staff actions without the same conditions.
 */
export function AdminShell({
  locale,
  t,
  section,
  children,
}: {
  locale: Locale;
  t: Dictionary;
  section: AdminSection;
  children: React.ReactNode;
}) {
  const supabase = getSupabase();
  const [state, setState] = useState<State>(() => lastReady ?? { kind: supabase ? "checking" : "unconfigured" });
  const [counts, setCounts] = useState<AdminCounts | null>(() => lastCounts);
  const [countsError, setCountsError] = useState<unknown>(null);

  const check = useCallback(async () => {
    if (!supabase) return;
    const settle = (next: State) => {
      const ready = next.kind === "ready" ? next : null;
      // Someone else's numbers must never carry over.
      if (ready?.userId !== lastReady?.userId) {
        lastCounts = null;
        setCounts(null);
      }
      lastReady = ready;
      setState(next);
    };
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return settle({ kind: "signedOut" });
    const { data: roleRows } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id);
    const roles = (roleRows ?? []).map((r) => r.role as Role);
    if (!isStaffRole(roles)) return settle({ kind: "denied" });
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== "aal2") return settle({ kind: "needsMfa", userId: auth.user.id, roles });
    const { data: isMainAdmin } = roles.includes("admin") ? await supabase.rpc("is_main_admin") : { data: false };
    settle({ kind: "ready", userId: auth.user.id, roles, isMainAdmin: isMainAdmin === true });
  }, [supabase]);

  useEffect(() => {
    void check();
  }, [check]);

  const ready = state.kind === "ready";
  const reloadCounts = useCallback(async () => {
    if (!supabase || !ready) return;
    const { data, error } = await supabase.rpc("admin_dashboard");
    setCountsError(error);
    if (error) return;
    lastCounts = data as AdminCounts;
    setCounts(lastCounts);
  }, [supabase, ready]);

  useEffect(() => {
    void reloadCounts();
    const onChange = () => void reloadCounts();
    window.addEventListener(ADMIN_CHANGED, onChange);
    window.addEventListener("focus", onChange);
    return () => {
      window.removeEventListener(ADMIN_CHANGED, onChange);
      window.removeEventListener("focus", onChange);
    };
  }, [reloadCounts]);

  // The section isn't on the page until access is confirmed, so the browser can't jump to it itself.
  useEffect(() => {
    if (ready && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready]);

  const staffUnread = useUnreadMessages(ready)?.staff ?? 0;
  const waiting = ready ? waitingItems(counts, staffUnread) : [];

  const a = t.admin;
  let body: React.ReactNode;
  switch (state.kind) {
    case "checking":
      body = <p className="text-slate-600">{a.access.checking}</p>;
      break;
    case "unconfigured":
      body = <Notice tone="info">{t.auth.notConfigured}</Notice>;
      break;
    case "signedOut":
      body = (
        <Notice tone="info">
          {a.access.signInRequired}{" "}
          <Link className="underline" href={href(locale, "account/sign-in")}>{t.nav.signIn}</Link>
        </Notice>
      );
      break;
    case "denied":
      body = <Notice tone="error">{a.access.denied}</Notice>;
      break;
    case "needsMfa":
      body = <MfaGate supabase={supabase!} t={t} onVerified={check} />;
      break;
    case "ready":
      body = (
        <AdminContext.Provider
          value={{ supabase: supabase!, userId: state.userId, roles: state.roles, isAdmin: state.roles.includes("admin"), t, locale, counts, countsError, waiting, reloadCounts }}
        >
          {visibleSections(state.roles, state.isMainAdmin).includes(section) ? children : <Notice tone="error">{section === "visitors" ? a.common.mainAdminOnly : a.common.adminOnly}</Notice>}
        </AdminContext.Provider>
      );
      break;
  }

  if (state.kind !== "ready") {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8">
        <h1 className="text-2xl font-bold text-sea-900">{a.title}</h1>
        <div className="mt-6">{body}</div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl lg:flex">
      <AdminNav locale={locale} t={t} roles={state.roles} isMainAdmin={state.isMainAdmin} section={section} waiting={waitingBySection(waiting)} />
      <div className="min-w-0 flex-1 px-4 py-6 lg:px-8 lg:py-8">
        <h1 className="text-2xl text-sea-900 sm:text-3xl">{a.nav[section]}</h1>
        <div className="mt-5">{body}</div>
      </div>
    </div>
  );
}
