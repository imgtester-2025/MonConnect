import type { AdminSection } from "@/lib/admin/access";

/**
 * The parts of each long admin page, shown one at a time as tabs. The most used comes first and opens
 * by default. Each has its own address (`admin/commercial#adverts`), a label in `t.admin.tools` and a
 * line in the admin search. Pages with one job have no entry.
 */
export const adminTools = {
  members: ["all", "waiting", "welcome"],
  moderation: ["reports", "queue"],
  feedback: ["inbox", "said"],
  bot: ["appeals", "decisions", "rules", "words"],
  commercial: ["claims", "adverts", "founding", "prices", "codes", "plans", "charity", "businesses"],
  prospects: ["directory", "prospects", "add"],
  communities: ["services", "helplines", "advice", "stories", "links", "welsh", "councillors", "councils"],
  news: ["events", "notices", "live", "upcoming", "posters", "magazine", "feeds", "schedule"],
  jobs: ["list", "feed"],
  places: ["list", "explore", "bookings", "import"],
  travel: ["ferries", "links", "boards", "stops"],
  radio: ["tracks", "station", "switch"],
  pass: ["orders", "residents", "partners", "options", "designs", "discount", "visits"],
  visitors: ["visits", "clicks"],
  settings: ["switches", "operator", "alerts", "social", "features", "categories", "site", "wording"],
  launch: ["live", "invitations", "stage", "readiness"],
} as const satisfies Partial<Record<AdminSection, readonly string[]>>;

export type ToolSection = keyof typeof adminTools;
export type ToolOf<S extends ToolSection> = (typeof adminTools)[S][number];

export const hasTools = (section: AdminSection): section is ToolSection => section in adminTools;

/** Which part to open: the one in the address, then the first with something waiting, then the first. */
export function openingTool(section: ToolSection, hash: string, waiting: readonly { section: AdminSection; tool?: string }[]): string {
  const tools: readonly string[] = adminTools[section];
  const asked = hash.replace(/^#/, "");
  if (tools.includes(asked)) return asked;
  return waiting.find((w) => w.section === section && w.tool && tools.includes(w.tool))?.tool ?? tools[0];
}
