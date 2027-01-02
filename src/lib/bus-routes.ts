import { metresBetween } from "@/lib/local-help";
import { withBase } from "@/lib/routes";

/**
 * Bus routes and timetables, from the files scripts/bus-routes.mjs builds out of the Bus Open
 * Data Service's timetable download. Everything here is the published timetable: live positions
 * come separately from the bus-positions Edge Function.
 */
export interface PlaceName { en: string; cy: string }
export interface RouteSummary {
  id: string;
  line: string;
  noc: string;
  operator: string;
  /** The last date the operator has published times for. */
  until: string;
  from: PlaceName;
  to: PlaceName;
  via: PlaceName[];
  past: string[];
}
export interface RouteIndex { published: string; routes: RouteSummary[] }
export interface Service { days: string; from: string; to: string; add: string[]; remove: string[] }
export interface Pattern {
  /** The place this run ends in, or its last stop's name in open country. */
  to: PlaceName;
  stops: string[];
  /** Positions in `stops` where passengers can't get on. */
  no_board: number[];
  /** Minutes from the first stop, one list per distinct set of running times. */
  timings: number[][];
  /** [service, first departure in minutes after midnight, timing]. */
  trips: [number, number, number][];
  path: [number, number][] | null;
}
export interface Direction { id: string; from: PlaceName; to: PlaceName; via: PlaceName[]; patterns: Pattern[] }
export interface BusRoute {
  id: string;
  line: string;
  noc: string;
  operator: string;
  published: string;
  until: string;
  stops: Record<string, [string, number, number]>;
  services: Service[];
  directions: Direction[];
}
export interface Journey {
  /** Departure from the chosen stop, in minutes after midnight (over 1440 is the next morning). */
  at: number;
  to: PlaceName;
  lastStop: string;
  calls: { stop: string; at: number }[];
}

async function read<T>(name: string): Promise<T | null> {
  const res = await fetch(withBase(`/data/bus/${name}.json`));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return (await res.json()) as T;
}
export const loadRoutes = () => read<RouteIndex>("routes");
export const loadRoute = (id: string) => (/^[a-z0-9-]{1,40}$/.test(id) ? read<BusRoute>(id) : Promise.resolve(null));
/** Which routes call at each stop, by NaPTAN code. */
export const loadStopRoutes = () => read<Record<string, string[]>>("stops");

/** [name, town or village, the same in Welsh, latitude, longitude, ids of the routes calling there]. */
export type LiveStop = [string, string | null, string | null, number, number, string[]];
/** Every stop in the area live buses are shown in. */
export const loadLiveStops = () => read<LiveStop[]>("live-stops");

export const placeName = (p: PlaceName, locale: string) => (locale === "cy" ? p.cy : p.en);

/** Whether a service runs on a date: extra and cancelled dates first, then its weekly pattern. */
export function runsOn(s: Service, date: string): boolean {
  if (s.add.includes(date)) return true;
  if (s.remove.includes(date)) return false;
  const day = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return date >= s.from && date <= s.to && s.days[day] === "1";
}

/** Every timetabled departure from a stop on a date, in time order. A bus ending there isn't one. */
export function journeysFrom(route: BusRoute, direction: Direction, stop: string, date: string): Journey[] {
  const running = route.services.map((s) => runsOn(s, date));
  const out: Journey[] = [];
  for (const p of direction.patterns) {
    p.stops.forEach((s, i) => {
      if (s !== stop || i === p.stops.length - 1 || p.no_board.includes(i)) return;
      for (const [service, start, timing] of p.trips) {
        if (!running[service]) continue;
        const times = p.timings[timing];
        out.push({
          at: start + times[i],
          to: p.to,
          lastStop: p.stops[p.stops.length - 1],
          calls: p.stops.slice(i).map((x, j) => ({ stop: x, at: start + times[i + j] })),
        });
      }
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The stops of a direction in travel order: the usual run first, then any only other runs use. */
export function stopsOf(d: Direction): string[] {
  const out: string[] = [];
  for (const p of d.patterns) {
    let after = -1;
    for (const s of p.stops) {
      const at = out.indexOf(s);
      if (at >= 0) after = Math.max(after, at);
      else out.splice(++after, 0, s);
    }
  }
  return out;
}

export function clock(min: number): string {
  const m = min % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** The date and minutes after midnight on Anglesey, wherever the visitor's own clock is set. */
export function islandNow(now: number): { date: string; minutes: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const key = (v: string) => v.toUpperCase().replace(/\s+/g, "");
/** Whether a live bus is on a route: same operator code and same line number. */
export const onRoute = (bus: { operator: string; line: string }, r: { noc: string; line: string }) =>
  key(bus.operator) === key(r.noc) && key(bus.line) === key(r.line);

/** Close enough to a stop to say a bus is at it, and the furthest a stop is still worth naming. */
const atStopM = 40;
const nearStopM = 1000;

/**
 * The stop closest to where a bus last reported itself: one its own route calls at when we have
 * the route, or else any stop. Null when none is near. A position that isn't recent is only ever
 * "near", because the bus has probably moved on.
 */
export function busStopNow(
  bus: { operator: string; line: string; lat: number; lon: number }, live: boolean, stops: LiveStop[], routes: RouteSummary[], locale: string,
): { at: boolean; stop: string } | null {
  const route = routes.find((r) => onRoute(bus, r));
  let best: LiveStop | null = null;
  let metres = nearStopM;
  for (const s of stops) {
    if (route && !s[5].includes(route.id)) continue;
    const d = metresBetween(bus, { lat: s[3], lon: s[4] });
    if (d <= metres) { best = s; metres = d; }
  }
  if (!best) return null;
  const place = locale === "cy" ? best[2] : best[1];
  return { at: live && metres <= atStopM, stop: place ? `${best[0]}, ${place}` : best[0] };
}

/** Routes matching typed text by number, place or operator, in either language. */
export function findRoutes(routes: RouteSummary[], query: string): RouteSummary[] {
  const plain = (v: string) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const q = plain(query.trim());
  if (!q) return routes;
  if (/^[a-z]?\d+[a-z]?$/.test(q)) return routes.filter((r) => plain(r.line).startsWith(q));
  return routes.filter((r) =>
    plain([r.line, r.operator, ...[r.from, r.to, ...r.via].flatMap((p) => [p.en, p.cy]), ...r.past].join(" ")).includes(q));
}
