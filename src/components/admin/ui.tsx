"use client";

import { useState } from "react";
import { inputClass } from "@/components/auth/field";
import { errorText } from "@/lib/admin/access";
import { format, type Dictionary } from "@/lib/i18n";

export function ReasonField({ t, value, onChange, id }: { t: Dictionary; value: string; onChange: (v: string) => void; id: string }) {
  return (
    <label className="block" htmlFor={id}>
      <span className="text-sm font-medium">{t.admin.common.reason}</span>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={500} className={inputClass} aria-describedby={`${id}-hint`} />
      <span id={`${id}-hint`} className="mt-0.5 block text-xs text-slate-500">{t.admin.common.reasonHint}</span>
    </label>
  );
}

/** Fired after any successful admin action, so the menu's waiting counts stay right. */
export const ADMIN_CHANGED = "mc-admin-changed";

/** Tracks the result of an admin action and renders it accessibly. */
export function useFeedback(t: Dictionary) {
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  return {
    ok: (text: string) => {
      setMessage({ tone: "ok", text });
      window.dispatchEvent(new Event(ADMIN_CHANGED));
    },
    fail: (error: unknown) => setMessage({ tone: "error", text: format(t.admin.common.error, { message: errorText(error) }) }),
    clear: () => setMessage(null),
    node: message ? (
      <p role={message.tone === "error" ? "alert" : "status"} className={`mt-3 rounded-md p-2 text-sm ${message.tone === "error" ? "bg-alert-100 text-alert-700" : "bg-teal-100 text-teal-700"}`}>
        {message.text}
      </p>
    ) : null,
  };
}

/** How many things are waiting. Nothing at zero. */
export function CountBadge({ count, t, className = "" }: { count: number; t: Dictionary; className?: string }) {
  if (count <= 0) return null;
  return (
    <span className={`min-w-5 rounded-full bg-coral-500 px-1.5 text-center text-xs font-bold leading-5 text-sea-950 ${className}`} data-admin-badge>
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">{format(t.admin.dashboard.waitingCount, { count })}</span>
    </span>
  );
}

// Taller on phones, where they are pressed with a thumb.
export const buttonPrimary = "rounded-md bg-teal-600 px-3 py-2.5 sm:py-1.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50";
export const buttonSecondary = "rounded-md border border-slate-300 bg-white px-3 py-2.5 sm:py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";
export const card = "rounded-lg border border-slate-200 bg-white p-4 sm:p-5";

export function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
