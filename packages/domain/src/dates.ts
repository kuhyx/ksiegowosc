// Calendar rules for tax deadlines. Dates are ISO strings "YYYY-MM-DD"; periods are "YYYY-MM".
// Public holidays: ustawa z 18.01.1951 o dniach wolnych od pracy, art. 1 pkt 1
// (24 December is a holiday from 2025, by the December 2024 amendment of that act).

export type IsoDate = string;
export type Period = string;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(d: IsoDate): [number, number, number] {
  const m = DATE.exec(d);
  if (!m) throw new SyntaxError(`not an ISO date: ${JSON.stringify(d)}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const toUtc = (d: IsoDate) => { const [y, m, day] = parts(d); return Date.UTC(y, m - 1, day); };
const fromUtc = (t: number): IsoDate => new Date(t).toISOString().slice(0, 10);

export function addDays(d: IsoDate, n: number): IsoDate {
  return fromUtc(toUtc(d) + n * 86_400_000);
}

/** 0 = Sunday ... 6 = Saturday. */
export const weekday = (d: IsoDate): number => new Date(toUtc(d)).getUTCDay();

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easter(year: number): IsoDate {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function publicHolidays(year: number): Set<IsoDate> {
  const e = easter(year);
  const fixed = ["01-01", "01-06", "05-01", "05-03", "08-15", "11-01", "11-11", "12-25", "12-26"];
  if (year >= 2025) fixed.push("12-24");
  return new Set([
    ...fixed.map((md) => `${year}-${md}`),
    e, addDays(e, 1), // Easter Sunday and Monday
    addDays(e, 49), // Pentecost (always a Sunday)
    addDays(e, 60), // Corpus Christi
  ]);
}

/** A day off for deadlines: Saturday, Sunday or a public holiday (Ordynacja podatkowa art. 12 § 5). */
export function isDayOff(d: IsoDate): boolean {
  const w = weekday(d);
  return w === 0 || w === 6 || publicHolidays(parts(d)[0]).has(d);
}

/** The deadline itself if it is a work day, else the next work day (art. 12 § 5 OP). */
export function deadline(d: IsoDate): IsoDate {
  let x = d;
  while (isDayOff(x)) x = addDays(x, 1);
  return x;
}

/** The last work day strictly before d (the NBP rate day for art. 31a VAT / art. 11a PIT). */
export function workDayBefore(d: IsoDate): IsoDate {
  let x = addDays(d, -1);
  while (isDayOff(x)) x = addDays(x, -1);
  return x;
}

export const periodOf = (d: IsoDate): Period => { parts(d); return d.slice(0, 7); };

export function addMonths(p: Period, n: number): Period {
  const [y, m] = p.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Day `day` of the month after period p, moved past days off: e.g. the JPK and VAT due date (day 25). */
export function dueInNextMonth(p: Period, day: number): IsoDate {
  return deadline(`${addMonths(p, 1)}-${String(day).padStart(2, "0")}`);
}
