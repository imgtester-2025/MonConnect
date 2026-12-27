"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AdminFind } from "@/components/admin/admin-find";
import { AdminMenuButton, AdminSidebar } from "@/components/admin/admin-nav";
import { MfaGate } from "@/components/admin/mfa-gate";
import { ToolLink } from "@/components/admin/tool-link";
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
  isMainAdmin: boolean;
  /** The page being shown. */
  section: AdminSection;
  t: Dictionary;
  locale: Locale;
  /** Dashboard numbers, shared with the menu. Null until they load. */
  counts: AdminCounts | null;
  countsError: unknown;
  /** The numbers have been asked for and answered, whether or not they came. */
  countsReady: boolean;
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
  const [countsReady, setCountsReady] = useState(() => lastCounts !== null);

  const check = useCallback(async () => {
    if (!supabase) return;
    const settle = (next: State) => {
      const ready = next.kind === "ready" ? next : null;
      // Someone else's numbers must never carry over.
      if (ready?.userId !== lastReady?.userId) {
        lastCounts = null;
        setCounts(null);
        setCountsReady(false);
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
    setCountsReady(true);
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
      body = visibleSections(state.roles, state.isMainAdmin).includes(section)
        ? children
        : <Notice tone="error">{section === "visitors" ? a.common.mainAdminOnly : a.common.adminOnly}</Notice>;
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

  const menu = { locale, t, roles: state.roles, isMainAdmin: state.isMainAdmin, section, waiting: waitingBySection(waiting) };
  const context = {
    supabase: supabase!, userId: state.userId, roles: state.roles, isAdmin: state.roles.includes("admin"), isMainAdmin: state.isMainAdmin, section, t, locale, counts, countsError, countsReady, waiting, reloadCounts
  };
  return (
    <AdminContext.Provider value={context}>
      <div className="min-h-dvh lg:flex">
        <AdminSidebar {...menu} />
        <div className="min-w-0 flex-1">
          <div data-admin-bar className="sticky top-0 z-40 flex min-h-14 items-center gap-1 border-b border-slate-200 bg-white px-2 lg:gap-4 lg:px-8">
            <AdminMenuButton {...menu} />
            <h1 className="min-w-0 flex-1 text-xl leading-tight text-sea-900 lg:text-2xl">{a.nav[section]}</h1>
            <AdminFind />
          </div>
          <div className="max-w-6xl px-4 pb-16 pt-4 lg:px-8 lg:pt-6">
            {section !== "dashboard" && <WaitingHere waiting={waiting.filter((w) => w.section === section)} t={t} />}
            {body}
          </div>
        </div>
      </div>
    </AdminContext.Provider>
  );
}

/** Says what the number beside this page in the menu is counting, with a link straight to it. */
function WaitingHere({ waiting, t }: { waiting: Waiting[]; t: Dictionary }) {
  if (waiting.length === 0) return null;
  return (
    <ul aria-label={t.admin.dashboard.waitingTitle} className="mb-4 divide-y divide-alert-700/20 rounded-md bg-alert-100 px-3 text-sm font-semibold text-alert-700" data-admin-waiting-here>
      {waiting.map((w) => {
        const text = <><span className="min-w-5 text-center text-base font-bold tabular-nums">{w.count.toLocaleString("en-GB")}</span> {t.admin.dashboard.waiting[w.key]}</>;
        return (
          <li key={w.key}>
            {w.tool
              ? <ToolLink to={w.section} tool={w.tool} className="flex min-h-11 items-center gap-2 underline underline-offset-2">{text}</ToolLink>
              : <span className="flex min-h-11 items-center gap-2">{text}</span>}
          </li>
        );
      })}
    </ul>
  );
}
