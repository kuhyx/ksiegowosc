// PIT-11 files land by themselves in tax.json "jobs": whatever PIT-11 sits in ~/Downloads (from e-Urząd Skarbowy or
// the payer's e-mail) or came from the phone (Dokumenty firmy > Z telefonu) is read (pit11.ts) and saved, a korekta
// before the first one, then the newest file. The server runs this before each PIT-36 preview; `ksiegowosc pit11`
// runs it and, while nothing is there, opens e-Urząd Skarbowy and waits for the download.
import { chmodSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Pit11, pit11FromPdfText, pit11FromXml, withJob } from "./pit11";

export interface Pit11Sync {
  /** Folders looked in: ~/Downloads and the phone's upload folder. */
  dirs: string[];
  /** tax.json. */
  settings: string;
  /** `pdftotext -layout` of a file. */
  pdfToText: (file: string) => string;
}

/** Only PDFs named like a PIT-11 are read (pdftotext is slow); any XML is, as it says its form itself. */
const candidate = (name: string) => /\.xml$/i.test(name) || (/\.pdf$/i.test(name) && /pit[-_ ]?11(?!\d)/i.test(name));

function me(settings: string): string {
  try {
    return String(JSON.parse(readFileSync(settings, "utf8")).pesel ?? "");
  } catch {
    return "";
  }
}

function read(d: Pit11Sync, file: string, pesel: string): Pit11 | undefined {
  try {
    return /\.xml$/i.test(file) ? pit11FromXml(readFileSync(file, "utf8"), pesel) : pit11FromPdfText(d.pdfToText(file));
  } catch {
    return undefined;
  }
}

/** Each PIT-11 found, the one to keep per year and payer: a korekta first, then the newest file. */
export function findPit11s(d: Pit11Sync, since = 0): { file: string; p: Pit11 }[] {
  const pesel = me(d.settings), best = new Map<string, { file: string; t: number; p: Pit11 }>();
  for (const dir of d.dirs.filter((x) => existsSync(x))) {
    for (const name of readdirSync(dir).filter(candidate)) {
      const file = join(dir, name), t = statSync(file).mtimeMs;
      if (t <= since) continue;
      const p = read(d, file, pesel);
      if (!p) continue;
      const key = `${p.year}|${p.nip || p.payer}`, had = best.get(key);
      if (!had || Number(p.korekta) - Number(had.p.korekta) > 0 || (p.korekta === had.p.korekta && t > had.t)) best.set(key, { file, t, p });
    }
  }
  return [...best.values()].map(({ file, p }) => ({ file, p }));
}

/** Saves each PIT-11 found that tax.json does not hold yet (by its file and sums); gives those it saved. */
export function syncPit11(d: Pit11Sync, since = 0): { file: string; p: Pit11 }[] {
  const saved: { file: string; p: Pit11 }[] = [];
  for (const x of findPit11s(d, since)) {
    const before = existsSync(d.settings) ? readFileSync(d.settings, "utf8") : "";
    const after = withJob(before, x.p, x.file);
    if (after === (before.trim() ? JSON.stringify(JSON.parse(before), null, 2) + "\n" : "")) continue;
    writeFileSync(d.settings, after, { mode: 0o600 });
    chmodSync(d.settings, 0o600);
    saved.push(x);
  }
  return saved;
}
