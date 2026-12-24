// Has the MF put out a newer PIT-36 print form? podatki.gov.pl "Formularze do druku PIT" lists each form by tax
// year ("data-year") with a link per version ("<h3>PIT-36(32)</h3>"). Asked at most once a day, when a PIT-36 PDF is
// made; the answer, or the error, waits in a JSON file. The box numbers of pit36-form.ts belong to one version, so a
// newer one is only told, never used by itself.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface DrukFound { form: string; version: number; year: number; url: string }
export interface DrukCheck { day: string; found?: DrukFound[]; error?: string }

/** Each print form on the page: its name, version, tax year and link. */
export function parseDrukiPage(html: string): DrukFound[] {
  const years = [...html.matchAll(/data-year="(\d{4})"/g)].map((m) => ({ at: m.index, year: Number(m[1]) }));
  return [...html.matchAll(/<a href="([^"]+)"[^>]*>\s*<h3>(PIT-36|PIT\/B)\((\d+)\)<\/h3>/g)].flatMap((m) => {
    const y = years.filter((v) => v.at < m.index).pop();
    return y ? [{ form: m[2]!, version: Number(m[3]), year: y.year, url: m[1]! }] : [];
  });
}

type Get = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** Today's check, from `file` when made today, else asked anew (an error is kept too, so it is not asked again). */
export async function drukCheck(file: string, page: string, today: string, get: Get = fetch): Promise<DrukCheck> {
  if (existsSync(file)) {
    try {
      const old = JSON.parse(readFileSync(file, "utf8")) as DrukCheck;
      if (old.day === today) return old;
    } catch { /* asked anew */ }
  }
  let c: DrukCheck;
  try {
    const r = await get(page, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const found = parseDrukiPage(await r.text());
    if (!found.some((f) => f.form === "PIT-36")) throw new Error("nie ma na niej PIT-36");
    c = { day: today, found };
  } catch (e) {
    c = { day: today, error: (e as Error).message };
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(c, null, 1));
  return c;
}

/** The newest PIT-36 for `year` when it is newer than `version`; else none. */
export function newerPit36(c: DrukCheck, year: number, version: number): DrukFound | undefined {
  return (c.found ?? []).filter((f) => f.form === "PIT-36" && f.year === year && f.version > version)
    .sort((a, b) => b.version - a.version)[0];
}
