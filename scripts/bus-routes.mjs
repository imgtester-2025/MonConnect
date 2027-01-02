// Builds public/data/bus/ (routes, stops served, timetables and route lines) for every bus route
// that calls on Anglesey, from the Bus Open Data Service's daily GTFS timetable file for Wales
// (Open Government Licence, no key needed). The deploy workflow runs this before each build, so
// timetables stay current; the committed copy is what a build uses if the download fails.
//
//   npm run bus-routes                 download and rebuild
//   npm run bus-routes -- file.zip     rebuild from a downloaded file
//
// Nothing is estimated: times, stops and running days are copied from the operators' files.
// Needs the `unzip` command.
import { spawn, execFileSync } from "node:child_process";
import { createWriteStream, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

const feedUrl = "https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/wales/";
const outDir = "public/data/bus";
/** NaPTAN area code: every stop on Anglesey starts with it. */
const islandPrefix = "541";
/** The area live buses are shown in, as in supabase/functions/_shared/buses.ts (busArea). */
const liveArea = { minLat: 53.12, maxLat: 53.44, minLon: -4.75, maxLon: -4.03 };
/** Fewer routes than this means the file is incomplete, so the old timetables are kept. */
const minRoutes = 10;

/** Town and village centres used to say where a route goes: [English, Welsh, lat, lon]. */
export const places = [
  ["Holyhead", "Caergybi", 53.309, -4.633], ["Llangefni", "Llangefni", 53.256, -4.311],
  ["Beaumaris", "Biwmares", 53.263, -4.091], ["Menai Bridge", "Porthaethwy", 53.226, -4.163],
  ["Amlwch", "Amlwch", 53.41, -4.343], ["Benllech", "Benllech", 53.32, -4.226],
  ["Llanfairpwll", "Llanfairpwll", 53.221, -4.207], ["Rhosneigr", "Rhosneigr", 53.229, -4.507],
  ["Valley", "Y Fali", 53.283, -4.563], ["Cemaes", "Cemaes", 53.413, -4.45],
  ["Moelfre", "Moelfre", 53.353, -4.237], ["Newborough", "Niwbwrch", 53.16, -4.36],
  ["Pentraeth", "Pentraeth", 53.277, -4.215], ["Gaerwen", "Gaerwen", 53.221, -4.272],
  ["Bodedern", "Bodedern", 53.292, -4.502], ["Llannerch-y-medd", "Llannerch-y-medd", 53.33, -4.375],
  ["Trearddur Bay", "Bae Trearddur", 53.278, -4.616], ["Brynsiencyn", "Brynsiencyn", 53.177, -4.268],
  ["Aberffraw", "Aberffraw", 53.19, -4.462], ["Malltraeth", "Malltraeth", 53.193, -4.392],
  ["Llangoed", "Llangoed", 53.295, -4.087], ["Talwrn", "Talwrn", 53.272, -4.267],
  ["Bodffordd", "Bodffordd", 53.264, -4.361], ["Gwalchmai", "Gwalchmai", 53.257, -4.412],
  ["Bryngwran", "Bryngwran", 53.269, -4.476], ["Caergeiliog", "Caergeiliog", 53.275, -4.533],
  ["Llanfachraeth", "Llanfachraeth", 53.312, -4.53], ["Llanfaethlu", "Llanfaethlu", 53.353, -4.534],
  ["Llanrhyddlad", "Llanrhyddlad", 53.37, -4.513], ["Rhosybol", "Rhosybol", 53.371, -4.366],
  ["Llanddona", "Llanddona", 53.291, -4.137],
  ["Bangor", "Bangor", 53.228, -4.129], ["Caernarfon", "Caernarfon", 53.139, -4.276],
];

export function metres(aLat, aLon, bLat, bLon) {
  const k = Math.PI / 180;
  const x = (bLon - aLon) * k * Math.cos(((aLat + bLat) / 2) * k);
  return Math.hypot(x, (bLat - aLat) * k) * 6371000;
}

/** The nearest named place within `reach` metres, or null. */
export function placeAt(lat, lon, reach = 1000) {
  let best = null;
  for (const [en, cy, pLat, pLon] of places) {
    const d = metres(lat, lon, pLat, pLon);
    if (d <= reach && (!best || d < best.d)) best = { en, cy, d };
  }
  return best && { en: best.en, cy: best.cy };
}

/** One CSV line, with "quoted, values". */
export function csvLine(line) {
  if (!line.includes('"')) return line.split(",");
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (c === "," && !quoted) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Minutes after midnight; a time past midnight stays above 1440, as GTFS writes it. */
export function minutes(hms) {
  const [h, m] = hms.split(":").map(Number);
  return h * 60 + m;
}

/** Drops points that sit within `tolerance` metres of the line without them (Douglas–Peucker). */
export function simplify(points, tolerance = 8) {
  if (points.length < 3) return points;
  const [aLat, aLon] = points[0];
  const [bLat, bLon] = points[points.length - 1];
  const kx = 111320 * Math.cos((aLat * Math.PI) / 180);
  const bx = (bLon - aLon) * kx;
  const by = (bLat - aLat) * 111320;
  const len = bx * bx + by * by;
  let far = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const px = (points[i][1] - aLon) * kx;
    const py = (points[i][0] - aLat) * 111320;
    const s = len ? Math.max(0, Math.min(1, (px * bx + py * by) / len)) : 0;
    const d = Math.hypot(px - s * bx, py - s * by);
    if (d > far) { far = d; at = i; }
  }
  if (far <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)];
}

/** A stop's name without its stand, and the town or village it is in unless the name already says. */
export function stopPlace(name, lat, lon) {
  const plain = name.replace(/`/g, "'").replace(/\s+(?:(?:Stand|Stop) \w{1,2}|[A-Z])$/, "").trim();
  const place = placeAt(lat, lon);
  const said = place && [place.en, place.cy].some((p) => plain.toLowerCase().includes(p.toLowerCase()));
  return { name: plain, place: said ? null : place };
}

const isoDate = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekday = (iso) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;

/** Whether a service runs on a date: its weekly pattern, then its extra and cancelled dates. */
export function serviceRuns(s, date) {
  if (s.add.includes(date)) return true;
  if (s.remove.includes(date)) return false;
  return date >= s.from && date <= s.to && s.days[weekday(date)] === "1";
}

/** The last date a service runs, or null when it never does. */
export function lastRun(s) {
  const extra = [...s.add].sort().pop() ?? null;
  for (let d = s.to; d >= s.from; d = addDays(d, -1)) if (serviceRuns(s, d)) return extra && extra > d ? extra : d;
  return extra;
}

/** The named places a run of stops passes, in order, each once in a row. */
export function placesAlong(stops) {
  const out = [];
  for (const s of stops) {
    const p = placeAt(s.lat, s.lon);
    if (p && out[out.length - 1]?.en !== p.en) out.push(p);
  }
  return out;
}

const slug = (v) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function rows(zip, file, onRow) {
  return new Promise((resolve, reject) => {
    const p = spawn("unzip", ["-p", zip, file], { stdio: ["ignore", "pipe", "inherit"] });
    let head = null;
    const done = new Promise((r) => p.on("close", r));
    p.on("error", reject);
    const rl = createInterface({ input: p.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      if (!line) return;
      if (!head) { head = Object.fromEntries(csvLine(line.replace(/^\uFEFF/, "")).map((h, i) => [h, i])); return; }
      onRow(line, head);
    });
    rl.on("close", () => void done.then((code) => (code === 0 ? resolve() : reject(new Error(`unzip ${file} failed (${code})`)))));
  });
}
const table = async (zip, file, keep = () => true) => {
  const out = [];
  await rows(zip, file, (line, head) => {
    const c = csvLine(line);
    const r = Object.fromEntries(Object.entries(head).map(([k, i]) => [k, c[i] ?? ""]));
    if (keep(r)) out.push(r);
  });
  return out;
};

async function main() {
  let zip = process.argv[2];
  let temp = null;
  if (!zip) {
    temp = mkdtempSync(join(tmpdir(), "bus-routes-"));
    zip = join(temp, "wales.zip");
    const res = await fetch(feedUrl, { headers: { "User-Agent": "MonConnect-bus-routes/1.0" }, signal: AbortSignal.timeout(300_000) });
    if (!res.ok || !res.body) throw new Error(`Bus Open Data Service returned ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));
  }
  try {
    execFileSync("unzip", ["-tqq", zip], { stdio: "inherit" });
    await build(zip);
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

async function build(zip) {
  const [info] = await table(zip, "feed_info.txt");
  const published = isoDate(info.feed_version.slice(0, 8));

  // Every trip that calls on the island. The file groups a trip's calls together, but not always
  // in order, so they are sorted by stop_sequence.
  const calls = new Map();
  let id = "";
  let buffer = [];
  const flush = () => {
    if (id && buffer.some((c) => c.stop.startsWith(islandPrefix))) calls.set(id, [...(calls.get(id) ?? []), ...buffer]);
    buffer = [];
  };
  await rows(zip, "stop_times.txt", (line, h) => {
    const c = csvLine(line);
    if (c[h.trip_id] !== id) { flush(); id = c[h.trip_id]; }
    buffer.push({ stop: c[h.stop_id], at: minutes(c[h.departure_time] || c[h.arrival_time]), seq: Number(c[h.stop_sequence]), board: c[h.pickup_type] !== "1" });
  });
  flush();

  const trips = await table(zip, "trips.txt", (r) => calls.has(r.trip_id));
  const wantedServices = new Set(trips.map((t) => t.service_id));
  const wantedShapes = new Set(trips.map((t) => t.shape_id).filter(Boolean));
  const wantedStops = new Set([...calls.values()].flat().map((c) => c.stop));
  const inLiveArea = (r) => Number(r.stop_lat) >= liveArea.minLat && Number(r.stop_lat) <= liveArea.maxLat
    && Number(r.stop_lon) >= liveArea.minLon && Number(r.stop_lon) <= liveArea.maxLon;
  const [agencies, routes, calendar, dates, stopRows] = await Promise.all([
    table(zip, "agency.txt"),
    table(zip, "routes.txt"),
    table(zip, "calendar.txt", (r) => wantedServices.has(r.service_id)),
    table(zip, "calendar_dates.txt", (r) => wantedServices.has(r.service_id)),
    table(zip, "stops.txt", (r) => wantedStops.has(r.stop_id) || inLiveArea(r)),
  ]);
  const agency = new Map(agencies.map((a) => [a.agency_id, a]));
  const route = new Map(routes.map((r) => [r.route_id, r]));
  const stops = new Map(stopRows.map((s) => [s.stop_id, { name: s.stop_name.replace(/`/g, "'"), lat: Number(Number(s.stop_lat).toFixed(5)), lon: Number(Number(s.stop_lon).toFixed(5)) }]));

  const shapes = new Map();
  await rows(zip, "shapes.txt", (line, h) => {
    const c = line.split(",");
    if (!wantedShapes.has(c[h.shape_id])) return;
    const pts = shapes.get(c[h.shape_id]) ?? shapes.set(c[h.shape_id], []).get(c[h.shape_id]);
    pts.push([Number(c[h.shape_pt_sequence]), Number(c[h.shape_pt_lat]), Number(c[h.shape_pt_lon])]);
  });

  const services = new Map();
  const service = (sid) => services.get(sid) ?? services.set(sid, { days: "0000000", from: published, to: published, add: [], remove: [] }).get(sid);
  for (const c of calendar) {
    Object.assign(service(c.service_id), {
      days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d) => c[d]).join(""),
      from: isoDate(c.start_date), to: isoDate(c.end_date),
    });
  }
  for (const d of dates) service(d.service_id)[d.exception_type === "1" ? "add" : "remove"].push(isoDate(d.date));

  // One page per operator and line: an operator can register the same line more than once.
  const lines = new Map();
  for (const t of trips) {
    const r = route.get(t.route_id);
    const a = agency.get(r.agency_id);
    const noc = (a.agency_noc || a.agency_id).toUpperCase();
    const key = slug(`${noc}-${r.route_short_name}`);
    const line = lines.get(key) ?? lines.set(key, { id: key, line: r.route_short_name, noc, operator: a.agency_name, trips: [] }).get(key);
    line.trips.push(t);
  }

  const index = [];
  const served = {};
  const files = [];
  for (const l of lines.values()) {
    const serviceIds = [...new Set(l.trips.map((t) => t.service_id))].filter((s) => (lastRun(service(s)) ?? "") >= published);
    if (serviceIds.length === 0) continue;
    const used = new Set();
    const directions = [];
    for (const dir of [...new Set(l.trips.map((t) => t.direction_id))].sort()) {
      const patterns = new Map();
      const seen = new Set();
      for (const t of l.trips) {
        const svc = serviceIds.indexOf(t.service_id);
        if (t.direction_id !== dir || svc < 0) continue;
        const cs = calls.get(t.trip_id).sort((a, b) => a.seq - b.seq);
        const key = cs.map((c) => c.stop + (c.board ? "" : "!")).join();
        const times = cs.map((c) => c.at - cs[0].at);
        // The same journey is sometimes published twice for one service.
        const same = `${key}|${svc}|${cs[0].at}|${times}`;
        if (seen.has(same)) continue;
        seen.add(same);
        const p = patterns.get(key) ?? patterns.set(key, {
          stops: cs.map((c) => c.stop), no_board: cs.flatMap((c, i) => (c.board ? [] : [i])), shape: null, timings: [], trips: [],
        }).get(key);
        if (!p.shape && t.shape_id && shapes.has(t.shape_id)) p.shape = t.shape_id;
        let timing = p.timings.findIndex((x) => x.join() === times.join());
        if (timing < 0) timing = p.timings.push(times) - 1;
        p.trips.push([svc, cs[0].at, timing]);
        cs.forEach((c) => used.add(c.stop));
      }
      if (patterns.size === 0) continue;
      const list = [...patterns.values()].sort((a, b) => b.trips.length - a.trips.length || b.stops.length - a.stops.length);
      const main = placesAlong(list[0].stops.map((s) => stops.get(s)));
      const end = (s) => placeAt(stops.get(s).lat, stops.get(s).lon, 1500) ?? { en: stops.get(s).name, cy: stops.get(s).name };
      const from = end(list[0].stops[0]);
      const to = end(list[0].stops[list[0].stops.length - 1]);
      const via = [...new Map(main.filter((p) => p.en !== from.en && p.en !== to.en).map((p) => [p.en, p])).values()];
      directions.push({
        id: dir, from, to, via,
        patterns: list.map(({ shape, ...p }) => ({
          ...p,
          to: end(p.stops[p.stops.length - 1]),
          trips: p.trips.sort((a, b) => a[1] - b[1]),
          // Where the operator publishes no line, the page joins the stops and says so.
          path: shape ? simplify(shapes.get(shape).sort((a, b) => a[0] - b[0]).map(([, lat, lon]) => [Number(lat.toFixed(5)), Number(lon.toFixed(5))])) : null,
        })),
      });
    }
    // A town circular passes no other place, so the list names some of its stops instead.
    const names = [...new Set(directions[0].patterns[0].stops.slice(1, -1).map((s) => stops.get(s).name))];
    const some = [0.2, 0.5, 0.8].map((f) => names[Math.floor(f * names.length)]);
    const past = directions[0].via.length ? [] : [...new Set(some.filter(Boolean))];
    const svcs = serviceIds.map(service);
    const until = svcs.map(lastRun).sort().pop();
    files.push([`${l.id}.json`, {
      id: l.id, line: l.line, noc: l.noc, operator: l.operator, published, until,
      stops: Object.fromEntries([...used].map((s) => { const v = stops.get(s); return [s, [v.name, v.lat, v.lon]]; })),
      services: svcs, directions,
    }]);
    index.push({ id: l.id, line: l.line, noc: l.noc, operator: l.operator, until, from: directions[0].from, to: directions[0].to, via: directions[0].via, past });
    for (const s of used) (served[s] ??= []).push(l.id);
  }
  if (index.length < minRoutes) throw new Error(`Only ${index.length} routes found: keeping the existing timetables`);
  index.sort((a, b) => a.line.localeCompare(b.line, "en", { numeric: true }) || a.noc.localeCompare(b.noc));

  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(outDir)) if (f.endsWith(".json")) rmSync(join(outDir, f));
  for (const [name, data] of files) writeFileSync(join(outDir, name), JSON.stringify(data));
  writeFileSync(join(outDir, "routes.json"), JSON.stringify({ published, routes: index }));
  writeFileSync(join(outDir, "stops.json"), JSON.stringify(served));
  // Every stop a live bus could be at, for naming where it is: [name, place, place in Welsh, lat, lon, routes].
  writeFileSync(join(outDir, "live-stops.json"), JSON.stringify(stopRows.filter(inLiveArea).map((r) => {
    const s = stops.get(r.stop_id);
    const { name, place } = stopPlace(s.name, s.lat, s.lon);
    return [name, place?.en ?? null, place?.cy ?? null, s.lat, s.lon, served[r.stop_id] ?? []];
  })));
  console.log(`bus-routes: ${index.length} routes, ${Object.keys(served).length} stops, published ${published}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((err) => { console.error(`bus-routes: ${err.message}`); process.exit(1); });
}
