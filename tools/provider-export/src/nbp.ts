// NBP table A mid rates (read-only GET to api.nbp.pl), cached on disk.
// Rule: the rate of the last work day before the cost or sale (art. 11a ust. 1 PIT, art. 31a VAT).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type IsoDate, addDays, workDayBefore } from "@ksiegowosc/domain";

export interface NbpRate { table: string; date: IsoDate; rate: string }
type Fetch = (url: string) => Promise<{ status: number; json(): Promise<unknown> }>;

/** The NBP mid as a string with 4 decimals, the way the table prints it. */
export function midText(mid: number): string {
  if (!(mid > 0)) throw new RangeError(`bad NBP mid ${mid}`);
  return mid.toFixed(4);
}

/**
 * The rate of the last NBP table before `day`. NBP may skip a work day, so on 404 we step back,
 * at most 10 days.
 */
export async function rateBefore(code: string, day: IsoDate, f: Fetch = fetch, cacheFile?: string): Promise<NbpRate> {
  const key = `${code.toUpperCase()}:${day}`;
  const cache: Record<string, NbpRate> = cacheFile && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : {};
  if (cache[key]) return cache[key]!;
  let d = workDayBefore(day);
  for (let i = 0; i < 10; i++, d = addDays(d, -1)) {
    const r = await f(`https://api.nbp.pl/api/exchangerates/rates/a/${code.toLowerCase()}/${d}/?format=json`);
    if (r.status === 404) continue;
    if (r.status !== 200) throw new Error(`NBP ${code} ${d}: HTTP ${r.status}`);
    const j = (await r.json()) as { rates: { no: string; effectiveDate: string; mid: number }[] };
    const x = j.rates[0]!;
    const out = { table: x.no, date: x.effectiveDate, rate: midText(x.mid) };
    if (cacheFile) {
      mkdirSync(dirname(cacheFile), { recursive: true });
      writeFileSync(cacheFile, JSON.stringify({ ...cache, [key]: out }, null, 1));
    }
    return out;
  }
  throw new Error(`NBP ${code}: no table in the 10 days before ${day}`);
}
