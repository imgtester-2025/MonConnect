// Shared, dependency-free helpers for the bridge-status Edge Function (unit-tested in tests/unit).
import { parseXmlFeed, zonedToUtc } from "./feeds.ts";

export interface BridgeAlert {
  ref: string;
  /** What is in force, in Traffic Wales's own words, such as "Speed limit 30 mph : Due to high winds". */
  text_en: string;
  /** The same alert from their Welsh feed; null when that couldn't be read. */
  text_cy: string | null;
  link_en: string | null;
  link_cy: string | null;
  updated_at: string | null;
}
export interface BridgeStatus {
  status: "live" | "unavailable";
  /** When Traffic Wales's feed was last read successfully. */
  checked_at: string | null;
  alerts: BridgeAlert[];
}

/** Traffic Wales's open feeds: updated every five minutes, no registration, credit required. */
export const bridgeFeeds = {
  en: "https://traffic.wales/feeds/incidents-events/rss.xml",
  cy: "https://traffig.cymru/porthiad/achlysuron-digwyddiadau/rss.xml",
};

export const unavailableBridge = (): BridgeStatus => ({ status: "unavailable", checked_at: null, alerts: [] });

/** A UK clock time such as "29/12/2026 20:52" after a label in the feed's description. */
function timeAfter(label: RegExp, text: string): string | null {
  const m = text.match(new RegExp(`${label.source}:\\s*(\\d{1,2})/(\\d{1,2})/(\\d{4})\\s+(\\d{1,2}):(\\d{2})`, "i"));
  return m ? zonedToUtc(+m[3], +m[2], +m[1], +m[4], +m[5]).toISOString() : null;
}

/** "A55 : Both directions : Britannia Bridge : Speed limit 30 mph" without the road and place. The words are never changed. */
export function restriction(title: string): string {
  const parts = title.split(" : ").map((p) => p.replace(/\s*:\s*$/, "").trim()).filter(Boolean);
  const at = parts.findIndex((p) => /britannia/i.test(p));
  const rest = parts.slice(at + 1);
  // One direction only matters to drivers, so it stays; "both directions" is the ordinary case.
  const way = parts.slice(0, Math.max(at, 0)).find((p) => /^(east|west|north|south)bound$|^tua'r /i.test(p));
  return rest.length > 0 ? [...(way ? [way] : []), ...rest].join(" : ") : parts.join(" : ");
}

const items = (xml: string) => {
  // An error page must never read as "no alerts".
  if (!/<rss\b/i.test(xml) || !/<\/rss>/i.test(xml)) throw new Error("the answer was not a feed");
  return parseXmlFeed(xml);
};
const alertId = (link: string | null) => link?.match(/\/(\d+)$/)?.[1] ?? null;

/** What Traffic Wales has in force on the Britannia Bridge now. The English feed decides; the Welsh one adds wording. */
export function bridgeAlerts(en: string, cy: string | null, now: number): BridgeAlert[] {
  let welsh: ReturnType<typeof parseXmlFeed> = [];
  try {
    welsh = cy ? items(cy) : [];
  } catch {
    // English is shown instead, marked as English.
  }
  return items(en).flatMap((i) => {
    if (!/britannia bridge/i.test(i.title) || /\bnow clear\b|\bcleared\b/i.test(i.title)) return [];
    const starts = timeAfter(/start (?:time|date)/, i.summary);
    if (starts && Date.parse(starts) > now) return [];
    const w = welsh.find((x) => x.ref === i.ref || (alertId(i.link) !== null && alertId(x.link) === alertId(i.link)));
    return [{
      ref: i.ref,
      text_en: restriction(i.title),
      text_cy: w ? restriction(w.title) : null,
      link_en: i.link,
      link_cy: w?.link ?? null,
      updated_at: timeAfter(/last updated/, i.summary) ?? i.published,
    }];
  });
}
