"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { ToolLink } from "@/components/admin/tool-link";
import { findEntries, findMatches } from "@/lib/admin/find";
import { format } from "@/lib/i18n";

/** Opens any admin page, or any part of one, by typing a word. Ctrl+K or / opens it from a keyboard. */
export function AdminFind() {
  const { t, roles, isMainAdmin } = useAdmin();
  const f = t.admin.find;
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const entries = useMemo(() => findEntries(t, roles, isMainAdmin), [t, roles, isMainAdmin]);
  const matches = findMatches(entries, query);

  const open = () => {
    if (dialog.current?.open) return;
    setQuery("");
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      const wanted = (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey);
      if (!wanted) return;
      e.preventDefault();
      open();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function onKeyDown(e: React.KeyboardEvent<HTMLDialogElement>) {
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>("li a")];
    const at = links.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Enter" && at < 0 && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      if (query.trim()) links[0]?.click();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = at + (e.key === "ArrowDown" ? 1 : -1);
      if (next < 0) e.currentTarget.querySelector("input")?.focus();
      else links[Math.min(next, links.length - 1)]?.focus();
    }
  }

  return (
    <>
      <button type="button" onClick={open} aria-haspopup="dialog" data-admin-find
        className="flex min-h-11 shrink-0 items-center gap-2 rounded-md px-2.5 text-sm text-slate-600 hover:bg-sea-100 whitespace-nowrap lg:min-h-9 lg:w-80 lg:border lg:border-slate-300 lg:bg-white">
        <SearchIcon />
        <span className="sr-only lg:not-sr-only">{f.open}</span>
        <kbd className="ml-auto hidden font-sans text-xs text-slate-500 lg:inline">Ctrl K</kbd>
      </button>
      <dialog ref={dialog} aria-label={f.open} onKeyDown={onKeyDown} onClick={(e) => e.target === e.currentTarget && close()}
        className="mx-auto mt-0 w-full max-w-xl rounded-b-lg bg-white p-0 text-slate-900 shadow-xl backdrop:bg-sea-950/60 max-sm:max-w-none sm:mt-[10vh] sm:rounded-lg">
        <div className="flex max-h-[80dvh] flex-col">
          <div className="flex items-center gap-2 border-b border-slate-200 p-3">
            <label className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-sea-900">{f.label}</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={f.example} autoFocus autoComplete="off" enterKeyHint="go"
                className="mt-1 block w-full rounded-md border border-slate-400 px-3 py-2 text-base placeholder:text-slate-500" />
            </label>
            <button type="button" onClick={close} className="min-h-11 self-end px-2 text-sm font-semibold text-teal-700">{f.close}</button>
          </div>
          <p role="status" className={matches.length ? "sr-only" : "p-4 text-slate-600"}>{matches.length === 0 && format(f.none, { query })}</p>
          <ul className="overflow-y-auto overscroll-contain p-2">
            {matches.map((m) => (
              <li key={`${m.section} ${m.tool ?? ""}`}>
                <ToolLink to={m.section} tool={m.tool} onClick={close}
                  className="flex min-h-11 flex-wrap items-center gap-x-3 rounded-md px-3 py-1.5 -outline-offset-2 hover:bg-sea-100">
                  <span className="font-semibold text-sea-900">{m.label}</span>
                  {m.page && <span className="ml-auto text-sm text-slate-600">{m.page}</span>}
                </ToolLink>
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </>
  );
}

function SearchIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 text-sea-900 lg:h-4 lg:w-4" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
      <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" />
    </svg>
  );
}
