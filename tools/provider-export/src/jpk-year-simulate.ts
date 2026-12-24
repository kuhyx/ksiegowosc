// Simulates the send of the yearly JPK of the books (jpk-year.ts) to the MF gate: it builds exactly what a send
// would hand over (the InitUpload with the AuthData, the encrypted ZIP part) and checks it, and sends nothing.
// Read-only always: the provider sends this file; no code in the repo talks to the live gate (jpk-gate.test.ts).
import { createDecipheriv, createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { formatPln, parsePln } from "@ksiegowosc/domain";
import { type AuthData, type Packed, buildAuthData, formCodeOf, packJpk } from "@ksiegowosc/xml/jpk-pack";
import type { YearJpk } from "./jpk-year";

/** The year whose PIT przychód signs a send on `today`: two years before the year of the send (MF rule). */
export const authYear = (today: string) => Number(today.slice(0, 4)) - 2;

/** A send of `year` can only happen once the year has ended: on `today`, or on 1 January after it. */
export const sendDay = (year: number, today: string) => (today > `${year}-12-31` ? today : `${year + 1}-01-01`);

export interface Simulation {
  packed: Packed;
  /** The AuthData before it is encrypted (holds your NIP, name, birth date and PIT sum: keep it private). */
  authXml?: string;
  authYear: number;
  /** "ok" lines and "DIFF"/"MISSING" lines; `ok` is false when any line is not "ok". */
  report: string[];
  ok: boolean;
}

export interface SimOptions {
  keyPem: string;
  /** YYYY-MM-DD in Warsaw. */
  today: string;
  /** For tests only: a real package takes a fresh random key and IV. */
  key?: Uint8Array;
  iv?: Uint8Array;
  at?: Date;
}

/** Opens the part the way the gate would (AES, then the one ZIP entry) and returns the XML inside. */
export function openPart(p: Packed): { name: string; xml: string } {
  const d = createDecipheriv("aes-256-cbc", p.secret.key, p.secret.iv);
  const zip = Buffer.concat([d.update(p.part.bytes), d.final()]);
  if (zip.readUInt32LE(0) !== 0x04034b50) throw new Error("the part is not a ZIP");
  const size = zip.readUInt32LE(18), n = zip.readUInt16LE(26), extra = zip.readUInt16LE(28);
  const name = zip.subarray(30, 30 + n).toString("utf8");
  return { name, xml: inflateRawSync(zip.subarray(30 + n + extra, 30 + n + extra + size)).toString("utf8") };
}

const tag = (xml: string, t: string) => new RegExp(`<${t}[^>]*>([^<]*)</${t}>`).exec(xml)?.[1];

/** The month lines where the file and the provider's KPiR differ (costs only for JPK_PKPIR: JPK_EWP holds sales). */
export function monthDiffs(r: YearJpk): string[] {
  if (!r.provider) return ["MISSING the provider's KPiR sums for the year (books.json): no month-by-month check"];
  const out: string[] = [], z = (g: number) => formatPln(g as never);
  for (const [i, m] of r.byMonth.entries()) {
    const f = r.provider.byMonth[i]!;
    if (m.income !== f.income) out.push(`DIFF ${m.period} income: file ${z(m.income)}, provider ${z(f.income)}`);
    if (r.kind === "JPK_PKPIR" && m.costs !== f.costs) out.push(`DIFF ${m.period} costs: file ${z(m.costs)}, provider ${z(f.costs)}`);
  }
  return out.length ? out : ["ok every month's sums match the provider's KPiR"];
}

export function simulateYearJpk(r: YearJpk, year: number, fileName: string, pitIncome: Record<string, string>, o: SimOptions): Simulation {
  const report: string[] = [];
  const y = authYear(sendDay(year, o.today)), v = pitIncome[String(y)];
  let auth: AuthData | undefined;
  if (v === undefined || v === "") {
    report.push(`MISSING the PIT przychód for ${y}, the gate's proof of who you are: run "ksiegowosc pit-income ${y}"`);
  } else {
    auth = { nip: r.who.nip, firstName: r.who.firstName, lastName: r.who.lastName, birthDate: r.who.birthDate, income: parsePln(v) };
    report.push(`ok AuthData: NIP, name, birth date, przychód from your PIT for ${y}`);
  }
  const packed = packJpk({ xml: r.xml, fileName, ...formCodeOf(r.xml), gateKeyPem: o.keyPem, ...(auth ? { auth } : {}), key: o.key, iv: o.iv, at: o.at });
  const opened = openPart(packed);
  report.push(opened.name === fileName && opened.xml === r.xml
    ? `ok the encrypted part opens to ${fileName}, byte for byte`
    : `DIFF the encrypted part does not open to the file`);
  const sha = createHash("sha256").update(r.xml, "utf8").digest("base64");
  const init = packed.initUpload;
  report.push(tag(init, "FileName") === fileName && init.includes(`>${sha}<`) && tag(init, "ContentLength") === String(Buffer.byteLength(r.xml))
    ? "ok InitUpload names the file, its size and its SHA-256"
    : "DIFF InitUpload does not match the file");
  report.push(...monthDiffs(r));
  if (r.provider) {
    const z = (g: number) => formatPln(g as never);
    report.push(r.provider.income === r.income ? `ok year income ${z(r.income)} = the provider` : `DIFF year income: file ${z(r.income)}, provider ${z(r.provider.income)}`);
  }
  return { packed, ...(auth ? { authXml: buildAuthData(auth) } : {}), authYear: y, report, ok: report.every((l) => l.startsWith("ok")) };
}
