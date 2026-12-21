"use client";

import { useUnreadMessages } from "@/components/messages/use-unread";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { MfaGate } from "@/components/admin/mfa-gate";
import { Notice } from "@/components/auth/field";
import { isStaffRole, visibleSections, type AdminSection } from "@/lib/admin/access";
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
  | { kind: "ready"; userId: string; roles: Role[] };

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
  const [state, setState] = useState<State>({ kind: supabase ? "checking" : "unconfigured" });

  const check = useCallback(async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return setState({ kind: "signedOut" });
    const { data: roleRows } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id);
    const roles = (roleRows ?? []).map((r) => r.role as Role);
    if (!isStaffRole(roles)) return setState({ kind: "denied" });
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setState({ kind: aal?.currentLevel === "aal2" ? "ready" : "needsMfa", userId: auth.user.id, roles });
  }, [supabase]);

  useEffect(() => {
    void check();
  }, [check]);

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
          value={{ supabase: supabase!, userId: state.userId, roles: state.roles, isAdmin: state.roles.includes("admin"), t, locale }}
        >
          {visibleSections(state.roles).includes(section) ? children : <Notice tone="error">{a.common.adminOnly}</Notice>}
        </AdminContext.Provider>
      );
      break;
  }

  const sections = state.kind === "ready" ? visibleSections(state.roles) : [];
  const staffUnread = useUnreadMessages(state.kind === "ready")?.staff ?? 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-2xl font-bold text-sea-900">{a.title}</h1>
      {sections.length > 0 && (
        <nav aria-label={a.title} className="mt-4 border-b border-slate-200">
          <ul className="-mb-px flex flex-wrap gap-1">
            {sections.map((s) => (
              <li key={s}>
                <Link
                  href={href(locale, s === "dashboard" ? "admin" : `admin/${s}`)}
                  aria-current={s === section ? "page" : undefined}
                  className="block border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-600 hover:text-sea-900 aria-[current=page]:border-teal-600 aria-[current=page]:text-sea-900"
                >
                  {a.nav[s]}
                  {s === "messages" && staffUnread > 0 && (
                    <span className="ml-1.5 rounded-full bg-coral-500 px-1.5 text-xs font-bold leading-5 text-white" data-admin-messages-badge>{staffUnread}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="mt-6">{body}</div>
    </div>
  );
}
