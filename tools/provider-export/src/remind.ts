// Reminders: rows due within `days` (default 5) or late and not done, as short lines for a desktop note; TODAY /
// TOMORROW / LATE mark the urgent ones. With the Tasks app (tasks-today.ts) a row not
// due yet is in on the day that the app has it for, and only then.
// A systemd user timer runs `cli.ts remind` each day at 09:00; Persistent=true catches up after the PC was off.
// Before the note it takes a fresh read-only provider snapshot if the newest is older than 20 hours, so "done" is current.
import { type IsoDate, addDays, deadline, formatPln } from "@ksiegowosc/domain";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type DueRow, nothingToPay, toPay } from "./due";
import { type Today, named } from "./tasks-today";

const plusDays = (d: IsoDate, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

export function reminders(rows: DueRow[], today: IsoDate, days = 5, tasks?: Today): string[] {
  const end = plusDays(today, days), tomorrow = plusDays(today, 1);
  const mark = (d: string) => (d < today ? "LATE " : d === today ? "TODAY " : d === tomorrow ? "TOMORROW " : "");
  return rows
    .filter((r) => !r.provider?.done && !nothingToPay(r))
    .map((r) => ({ soon: r.date <= end, key: `due ${r.kind} ${r.period ?? r.date}`, line: `${mark(r.date)}${r.date} ${r.kind}${r.period ? ` ${r.period}` : ""}`
      + `${toPay(r) ? ` ${formatPln(toPay(r)!)} zł` : ""}${r.check === "DIFF" ? " (DIFF vs the provider)" : ""}` }))
    .filter(({ soon, key, line }) => (soon || tasks) && named(line, key, tasks)).map(({ line }) => line);
}

export const TIMER_UNITS = {
  "ksiegowosc-remind.service": (repo: string, bun: string) =>
    `[Unit]\nDescription=ksiegowosc: what is due soon\n\n[Service]\nType=oneshot\nWorkingDirectory=${repo}\n# new bank lines over PSD2 when linked (docs/bank.md); "-": a bank hiccup never stops the note\nExecStartPre=-${bun} tools/bank/src/cli.ts fetch quiet\n# Allegro's page Kupione when the browser is shut: it runs on a hidden screen for a minute (docs/spending.md)\nExecStartPre=-${bun} tools/bank/src/allegro-hidden.ts\n# a new 19% health cap on api.sejm.gov.pl (docs/liniowy.md)\nExecStartPre=-${bun} tools/provider-export/src/health-cap-cli.ts quiet\n# each step of Kontrola's timeline from its first day (apps/server/src/plan-notes.ts, read by toolNotes)\nExecStartPre=-${bun} apps/server/src/plan-notes.ts\nExecStart=${bun} tools/provider-export/src/cli.ts remind\n`,
  "ksiegowosc-remind.timer": () =>
    `[Unit]\nDescription=ksiegowosc: daily reminder\n\n[Timer]\nOnCalendar=*-*-* 09:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`,
} as const;

/** A note is urgent (critical) when something is late or due by tomorrow. */
export const urgent = (lines: string[]) => lines.some((l) => /^(LATE|TODAY|TOMORROW) /.test(l));

// Snapshot folders are named by their UTC time: 2026-01-02T10-00-00.
const snapTime = (name: string) => Date.parse(`${name.slice(0, 10)}T${name.slice(11).replace(/-/g, ":")}Z`);

/** The newest snapshot is too old for a reminder (or there is none). */
export const isStale = (names: string[], now: number, hours = 20) => {
  const t = names.length ? snapTime([...names].sort().at(-1)!) : NaN;
  return !(now - t < hours * 3_600_000);
};


/**
 * The lines tools leave for the note in ~/.local/share/ksiegowosc/<tool>/note.txt: bank (the link ends), caps (a monthly limit),
 * wait (a buy you slept on), allegro (the last paste of the orders is over 30 days old),
 * health-cap (a new 19% cap) and plan (each step of Kontrola's timeline, apps/server/src/plan-notes.ts). Each tool writes its file and removes it once all is well.
 */
export function toolNotes(root = join(homedir(), ".local/share/ksiegowosc")): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root).sort().map((d) => join(root, d, "note.txt")).filter((f) => existsSync(f))
    .map((f) => readFileSync(f, "utf8").trim()).filter(Boolean);
}

/** The spis z natury of 31 December, signed in the app (apps/server/src/remanent.ts names it the same). */
export const signedRemanent = (year: number) => `spis-z-natury-${year}-12-31-podpisany.pdf`;

/** The year whose spis z natury is due from `today`: 31 December that year, January the year before; else 0. */
export function remanentYear(today: IsoDate): number {
  const md = today.slice(5);
  return md === "12-31" ? Number(today.slice(0, 4)) : md < "02-01" ? Number(today.slice(0, 4)) - 1 : 0;
}

/** Where the spis of a year is: sent to the accountant (accountant.json), signed but not sent, or neither. */
export type SpisState = "sent" | "signed" | "none";

/**
 * From 31 December to the end of January, until the accountant has it: the spis z natury waits in the app (Koniec
 * roku). Due 5 January: TODAY then, LATE after. Null in a ryczałt year (no KPiR, no spis) or once sent. Signed but not
 * sent (the mail failed): the note says so and names the step's key. One way to sign, on the phone and the PC alike:
 * „Podpisz” in the app (podpis zaufany on the PC); the note has no key.
 */
export function remanentNote(today: IsoDate, state: (year: number) => SpisState, ryczalt: (year: number) => boolean): string | null {
  const md = today.slice(5), year = remanentYear(today), st = year ? state(year) : "sent";
  if (!year || ryczalt(year) || st === "sent") return null;
  const mark = md === "01-05" ? "TODAY " : md > "01-05" && md < "12-31" ? "LATE " : "";
  if (st === "signed") return `${mark}${year + 1}-01-05 Spis z natury ${year} podpisany, ale nie wysłany: Koniec roku > Spis > Wyślij`;
  return `${mark}${year + 1}-01-05 Spis z natury ${year} gotowy: podpisz w mObywatelu (Koniec roku > Spis)`;
}

/**
 * From 1 January to the ryczałt deadline (20 February, or the next working day), while tax.json/the provider still has
 * no ryczałt for the year: file the change in CEIDG (the step "Forma w 2027", so the line has its name). Not earlier: CEIDG takes no "Data powstania zmiany" from the
 * future, so the change of 1 January can only be sent from 1 January. TODAY on the deadline itself.
 */
export function ryczaltNote(today: IsoDate, ryczalt: (year: number) => boolean, sent?: { filed: string; told?: string; read?: unknown }): string | null {
  const year = Number(today.slice(0, 4)), due = deadline(`${year}-02-20` as IsoDate);
  if (today > due || ryczalt(year) || ryczalt(year - 1) || sent?.told) return null;
  const start = `${today === due ? "TODAY " : ""}${due} Forma w ${year}: `;
  if (!sent) return `${start}złóż zmianę na ryczałt w CEIDG z datą 01-01-${year} (Moja firma > Koniec roku > Forma opodatkowania > Krok po kroku)`;
  // Sent, and no yes in Gmail (the server's form-change.ts looks): CEIDG works on work days only, so the 5 days start on
  // the first one and end on one (sent on Friday 1 January: from Monday the 4th to Monday the 11th).
  const quiet = today >= deadline(addDays(deadline(sent.filed as IsoDate), 5));
  return sent.read || quiet ? `${start}CEIDG nie potwierdził wniosku z ${sent.filed}. Sprawdź go na biznes.gov.pl (Moja firma)` : null;
}

/**
 * From 15 February (when e-Urząd Skarbowy shows it) to 30 April, while another payer's PIT-11 of last year (tax.json
 * pit11From) is not read yet (no jobs): fetch it in the app. Its day: the end of February, the payer's own deadline.
 */
export function pit11Note(today: IsoDate, s: { pit11From?: Record<string, string>; jobs?: Record<string, unknown[]> }): string | null {
  const year = Number(today.slice(0, 4)) - 1, md = today.slice(5), from = s.pit11From?.[year];
  if (md < "02-15" || md > "04-30" || !from || s.jobs?.[year]?.length) return null;
  return `${deadline(`${year + 1}-02-28` as IsoDate)} PIT-11 za ${year} od ${from}: pobierz go w aplikacji (Moja firma > Koniec roku > Pobierz z e-Urzędu)`;
}

/**
 * From 15 February (Twój e-PIT opens) to 30 April, once the year's PIT-36 is ready (`ready`: December closed and the
 * PIT-11 read, apps/server/src/pit36-guide.ts) and you have not said it went (pit36-filed.json): send it.
 */
export function pit36Note(today: IsoDate, ready: (year: number) => boolean, filed: Record<string, string>): string | null {
  const year = Number(today.slice(0, 4)) - 1, md = today.slice(5);
  if (md < "02-15" || md > "04-30" || filed[year] || !ready(year)) return null;
  return `${deadline(`${year + 1}-04-30` as IsoDate)} PIT-36 za ${year} gotowy: wyślij go w Twoim e-PIT (Moja firma > Koniec roku > PIT-36 za ${year} > Krok po kroku)`;
}

/**
 * A letter in the e-Doręczenia box (from apps/server/src/ade-mail.ts's Gmail cache, ade-mail.json: Poczta Polska's
 * "nowe przesyłki" mails): the box deletes it 180 days after it came, so the note shows it over its last 14 days.
 * TOMORROW and TODAY on the last two. Gmail cannot tell whether you opened it, so the line says "if"; a letter that
 * ade-box.json (what the box showed, apps/server/src/ade-box.ts) has opened drops out.
 */
export function adeLetterNotes(today: IsoDate, file: string, boxFile = join(dirname(file), "ade-box.json")): string[] {
  if (!existsSync(file)) return [];
  const m = JSON.parse(readFileSync(file, "utf8")) as { ade?: string; letters?: { day: string; id: string }[] };
  const box = existsSync(boxFile) ? JSON.parse(readFileSync(boxFile, "utf8")) as { ade: string; letters: { id: string; received?: string }[] } : null;
  const opened = new Set(box?.ade === m.ade ? box!.letters.filter((l) => l.received).map((l) => l.id) : []);
  return (m.letters ?? []).filter((l) => !opened.has(l.id)).map((l) => ({ came: l.day, last: plusDays(l.day as IsoDate, 179) }))
    .filter(({ last }) => today <= last && today >= plusDays(last as IsoDate, -13))
    .map(({ came, last }) => `${last === today ? "TODAY " : last === plusDays(today, 1) ? "TOMORROW " : ""}${last} List w e-Doręczeniach `
      + `(przyszedł ${came}, ${m.ade}): jeśli go nie otworzyłeś, otwórz na edoreczenia.gov.pl albo w mObywatelu, potem skrzynka go usuwa`);
}
