import { visibleGroups, type AdminSection } from "@/lib/admin/access";
import { adminTools, hasTools } from "@/lib/admin/tools";
import type { Role } from "@/lib/auth/permissions";
import type { Dictionary } from "@/lib/i18n";

export interface FindEntry {
  section: AdminSection;
  tool?: string;
  label: string;
  /** The page a part belongs to. */
  page?: string;
  words: string;
}

type Labels = Record<string, Record<string, string> | undefined>;

/** Everything a member of staff can open, in menu order: each page, then its parts. */
export function findEntries(t: Dictionary, roles: readonly Role[], isMainAdmin: boolean): FindEntry[] {
  const { nav } = t.admin;
  const tools = t.admin.tools as Labels;
  const words = t.admin.find.words as Labels;
  const sections: AdminSection[] = ["dashboard", ...visibleGroups(roles, isMainAdmin).flatMap((g) => g.sections)];
  return sections.flatMap((section) => [
    { section, label: nav[section], words: words.pages?.[section] ?? "" },
    ...(hasTools(section) ? adminTools[section] : []).map((tool) => ({
      section, tool, label: tools[section]?.[tool] ?? tool, page: nav[section], words: words[section]?.[tool] ?? "",
    })),
  ]);
}

const split = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Entries where every word typed starts a word in the entry. Matches in the name itself come first. */
export function findMatches(entries: readonly FindEntry[], query: string): FindEntry[] {
  const typed = split(query);
  const has = (text: string) => {
    const known = split(text);
    return typed.every((q) => known.some((k) => k.startsWith(q)));
  };
  if (typed.length === 0) return entries.filter((e) => !e.tool);
  const named = entries.filter((e) => has(e.label));
  return [...named, ...entries.filter((e) => !named.includes(e) && has(`${e.label} ${e.page ?? ""} ${e.words}`))];
}
