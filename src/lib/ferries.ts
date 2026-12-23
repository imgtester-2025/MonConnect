export type FerryDirection = "from_holyhead" | "to_holyhead";
export const ferryDirections: FerryDirection[] = ["from_holyhead", "to_holyhead"];

/** One scheduled sailing and the dates it runs. Times are local, "HH:MM" or "HH:MM:SS". */
export interface FerrySailing {
  id: string;
  operator_id: string;
  direction: FerryDirection;
  departs: string;
  arrives: string;
  first_date: string;
  last_date: string | null;
  checked_on: string;
}
export interface FerryOperator {
  id: string;
  name: string;
  name_cy: string | null;
  website: string | null;
  status_url: string | null;
}

export const hhmm = (time: string) => time.slice(0, 5);
/** An arrival earlier on the clock than the departure is on the next day. */
export const arrivesNextDay = (s: Pick<FerrySailing, "departs" | "arrives">) => s.arrives < s.departs;

/** The date and time in Holyhead (and Dublin, which keeps the same time). */
export function holyheadNow(now: Date): { date: string; time: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/** Times checked too long ago are not shown: ferry timetables change, and old times would mislead. */
export const recentlyChecked = (s: Pick<FerrySailing, "checked_on">, today: string, maxDays: number) =>
  dayNumber(today) - dayNumber(s.checked_on) <= maxDays;

/** The sailings that leave on a date in one direction, earliest first. */
export function sailingsOn(all: FerrySailing[], direction: FerryDirection, date: string): FerrySailing[] {
  return all
    .filter((s) => s.direction === direction && s.first_date <= date && (!s.last_date || s.last_date >= date))
    .sort((a, b) => a.departs.localeCompare(b.departs));
}
