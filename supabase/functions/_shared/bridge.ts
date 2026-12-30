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
  /** The Britannia Bridge. */
  alerts: BridgeAlert[];
  /** Everything else on Traffic Wales's roads on the island and the Menai Bridge, with road and place. */
  roads: BridgeAlert[];
}

/** Traffic Wales's open feeds: updated every five minutes, no registration, credit required. */
export const bridgeFeeds = {
  en: "https://traffic.wales/feeds/incidents-events/rss.xml",
  cy: "https://traffig.cymru/porthiad/achlysuron-digwyddiadau/rss.xml",
};

export const unavailableBridge = (): BridgeStatus => ({ status: "unavailable", checked_at: null, alerts: [], roads: [] });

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

type Item = ReturnType<typeof parseXmlFeed>[number] & { point: { lat: number; lon: number } | null };
const items = (xml: string): Item[] => {
  // An error page must never read as "no alerts".
  if (!/<rss\b/i.test(xml) || !/<\/rss>/i.test(xml)) throw new Error("the answer was not a feed");
  return (xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []).flatMap((block) => {
    const at = block.match(/<georss:point>\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/i);
    return parseXmlFeed(block).map((i) => ({ ...i, point: at ? { lat: Number(at[1]), lon: Number(at[2]) } : null }));
  });
};
const alertId = (link: string | null) => link?.match(/\/(\d+)$/)?.[1] ?? null;

// The middle of the Menai Strait, west to east, as longitude and latitude.
const strait = [[-4.75, 53.12], [-4.33, 53.125], [-4.27, 53.165], [-4.183, 53.2165], [-4.163, 53.2203], [-4.12, 53.24], [-4.08, 53.26], [-4.03, 53.285]];
/** On Anglesey or one of its two bridges; Bangor, Caernarfon and the mainland A55 are not. */
export function onAnglesey({ lat, lon }: { lat: number; lon: number }): boolean {
  const n = strait.findIndex(([x], i) => i > 0 && lon <= x);
  if (lon < strait[0][0] || n < 1 || lat > 53.45) return false;
  const [[x1, y1], [x2, y2]] = [strait[n - 1], strait[n]];
  // About 400 metres of slack, so both ends of the bridges count.
  return lat >= y1 + ((lon - x1) / (x2 - x1)) * (y2 - y1) - 0.004;
}
const plain = (title: string) => title.split(" : ").map((p) => p.replace(/\s*:\s*$/, "").trim()).filter(Boolean).join(" : ");

/** What Traffic Wales has in force now on the island's trunk roads. The English feed decides; the Welsh one adds wording. */
export function islandAlerts(en: string, cy: string | null, now: number): Pick<BridgeStatus, "alerts" | "roads"> {
  let welsh: Item[] = [];
  try {
    welsh = cy ? items(cy) : [];
  } catch {
    // English is shown instead, marked as English.
  }
  const out: Pick<BridgeStatus, "alerts" | "roads"> = { alerts: [], roads: [] };
  for (const i of items(en)) {
    const bridge = /britannia bridge/i.test(i.title);
    if (!bridge && !/menai (suspension )?bridge|anglesey|holyhead/i.test(i.title) && !(i.point && onAnglesey(i.point))) continue;
    if (/\bnow clear\b|\bcleared\b/i.test(i.title)) continue;
    const starts = timeAfter(/start (?:time|date)/, i.summary);
    if (starts && Date.parse(starts) > now) continue;
    const w = welsh.find((x) => x.ref === i.ref || (alertId(i.link) !== null && alertId(x.link) === alertId(i.link)));
    const words = bridge ? restriction : plain;
    out[bridge ? "alerts" : "roads"].push({
      ref: i.ref,
      text_en: words(i.title),
      text_cy: w ? words(w.title) : null,
      link_en: i.link,
      link_cy: w?.link ?? null,
      updated_at: timeAfter(/last updated/, i.summary) ?? i.published,
    });
  }
  return out;
}
