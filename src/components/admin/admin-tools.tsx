"use client";

import { useEffect, useRef, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { CountBadge } from "@/components/admin/ui";
import { adminTools, openingTool, type ToolOf, type ToolSection } from "@/lib/admin/tools";

/**
 * A long admin page as tabs, one part at a time. A part loads the first time it is opened and then
 * stays on the page, hidden, so half-written forms survive a look at another tab.
 */
export function AdminTools<S extends ToolSection>({ section, panels }: { section: S; panels: Record<ToolOf<S>, React.ReactNode> }) {
  const { t, waiting, countsReady } = useAdmin();
  const tools: readonly ToolOf<S>[] = adminTools[section];
  const labels = t.admin.tools[section] as Record<ToolOf<S>, string>;
  const [active, setActive] = useState<ToolOf<S> | null>(null);
  const [opened, setOpened] = useState<readonly ToolOf<S>[]>([]);
  const strip = useRef<HTMLUListElement>(null);
  const first = useRef<string | null>(null);

  // Waits for the counts, so the page can open on what needs doing.
  useEffect(() => {
    if (!countsReady) return;
    const open = () => {
      // Later on, an address without a part means the one the page opened on.
      first.current ??= openingTool(section, "", waiting);
      const next = openingTool(section, window.location.hash, [{ section, tool: first.current }]) as ToolOf<S>;
      setActive(next);
      setOpened((all) => (all.includes(next) ? all : [...all, next]));
    };
    open();
    window.addEventListener("hashchange", open);
    window.addEventListener("popstate", open);
    return () => {
      window.removeEventListener("hashchange", open);
      window.removeEventListener("popstate", open);
    };
    // Counts that change later must not move the page under someone's hands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countsReady, section]);

  // Brings the open tab into view on a phone, moving the strip only and never the page.
  useEffect(() => {
    const list = strip.current;
    const tab = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && tab) list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2 });
  }, [active]);

  if (!active) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  const count = (tool: string) => waiting.filter((w) => w.section === section && w.tool === tool).reduce((sum, w) => sum + w.count, 0);

  return (
    <div data-admin-tools={active}>
      <nav aria-label={t.admin.parts} className="-mx-4 border-b border-slate-300 lg:mx-0">
        <ul ref={strip} className="relative flex overflow-x-auto px-4 [scrollbar-width:none] lg:flex-wrap lg:px-0">
          {tools.map((tool) => (
            <li key={tool} className="shrink-0">
              <a href={`#${tool}`} aria-current={tool === active ? "true" : undefined} data-admin-tool={tool}
                className="flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-4 border-transparent px-3 text-sm font-semibold text-slate-600 -outline-offset-4 hover:text-sea-900 aria-[current=true]:border-teal-600 aria-[current=true]:text-sea-900">
                {labels[tool]}
                <CountBadge count={count(tool)} t={t} />
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {opened.map((tool) => (
        <div key={tool} hidden={tool !== active} className="mt-5 space-y-5">{panels[tool]}</div>
      ))}
    </div>
  );
}
