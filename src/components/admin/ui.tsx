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

/** Tracks the result of an admin action and renders it accessibly. */
export function useFeedback(t: Dictionary) {
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  return {
    ok: (text: string) => setMessage({ tone: "ok", text }),
    fail: (error: unknown) => setMessage({ tone: "error", text: format(t.admin.common.error, { message: errorText(error) }) }),
    clear: () => setMessage(null),
    node: message ? (
      <p role={message.tone === "error" ? "alert" : "status"} className={`mt-3 rounded-md p-2 text-sm ${message.tone === "error" ? "bg-alert-100 text-alert-700" : "bg-teal-100 text-teal-700"}`}>
        {message.text}
      </p>
    ) : null,
  };
}

export const buttonPrimary = "rounded-md bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50";
export const buttonSecondary = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";
export const card = "rounded-xl bg-white p-5 shadow-sm";

export function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
