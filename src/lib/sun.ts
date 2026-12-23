/**
 * Sunrise and sunset for the middle of Anglesey, or another place given, worked out from the date (NOAA's solar
 * equations, good to a minute or two for a flat horizon). Nothing is fetched.
 */
const middle = { lat: 53.28, lon: -4.38 };
const rad = Math.PI / 180;

/** The UK calendar day, as year, month and day numbers. */
function ukDay(now: Date): [number, number, number] {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now).map((x) => [x.type, Number(x.value)]),
  );
  return [p.year, p.month, p.day];
}

export function sunTimes(now: Date, { lat, lon }: { lat: number; lon: number } = middle): { sunrise: Date; sunset: Date } {
  const [y, m, d] = ukDay(now);
  const midnight = Date.UTC(y, m - 1, d);
  const century = (midnight / 86400000 + 0.5 + 2440587.5 - 2451545) / 36525;
  const meanLon = (280.46646 + century * 36000.76983) % 360;
  const anomaly = 357.52911 + century * 35999.05029;
  const ecc = 0.016708634 - century * 0.000042037;
  const centre =
    Math.sin(anomaly * rad) * (1.914602 - century * 0.004817) + Math.sin(2 * anomaly * rad) * 0.019993 + Math.sin(3 * anomaly * rad) * 0.000289;
  const node = (125.04 - 1934.136 * century) * rad;
  const sunLon = (meanLon + centre - 0.00569 - 0.00478 * Math.sin(node)) * rad;
  const tilt = (23.4393 - century * 0.013 + 0.00256 * Math.cos(node)) * rad;
  const decl = Math.asin(Math.sin(tilt) * Math.sin(sunLon));
  const v = Math.tan(tilt / 2) ** 2;
  const equation =
    (4 / rad) *
    (v * Math.sin(2 * meanLon * rad) - 2 * ecc * Math.sin(anomaly * rad) + 4 * ecc * v * Math.sin(anomaly * rad) * Math.cos(2 * meanLon * rad) -
      0.5 * v * v * Math.sin(4 * meanLon * rad) - 1.25 * ecc * ecc * Math.sin(2 * anomaly * rad));
  const half = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
  const noon = 720 - 4 * lon - equation;
  const at = (minutes: number) => new Date(midnight + minutes * 60000);
  return { sunrise: at(noon - 4 * half), sunset: at(noon + 4 * half) };
}

export type Season = "winter" | "spring" | "summer" | "autumn";
export function seasonOf(now: Date): Season {
  const month = ukDay(now)[1];
  return month === 12 || month <= 2 ? "winter" : month <= 5 ? "spring" : month <= 8 ? "summer" : "autumn";
}
