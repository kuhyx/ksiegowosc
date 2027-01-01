// The month's JPK comes by itself: while a month's JPK is to be sent, the server looks in Gmail for your accountant's
// e-mail each 15 minutes. jpk-mail.ts keeps the file (Dokumenty firmy, and Pobrane on the PC, where the ministry's
// page picks it); here a new file gives a note on the PC at once, and on the phone at its next check (docs/push.md).
import { type IsoDate } from "@ksiegowosc/domain";
import { type DueRow, dueRows, openRows } from "@ksiegowosc/provider-export/due";
import { readNote, saveNote } from "@ksiegowosc/provider-export/phone-note";
import { readAccountant } from "./accountant";
import type { Data } from "./app";
import { type JpkMail, type JpkMailDeps, jpkMailNow } from "./jpk-mail";

/** The months whose JPK is ready to send and not sent. */
export const jpkOpen = (d: Data, today: IsoDate): DueRow[] =>
  openRows(dueRows(d.books, d.inf, d.settings, today, 60), today)
    .filter((r) => r.kind === "JPK_V7M" && r.amount !== undefined && r.provider?.status !== "sent");

export interface JpkWatch { load: () => Promise<Data>; today: () => IsoDate; config: string; jpk: JpkMailDeps }

/** One look, for each open month. */
export async function lookJpk(x: JpkWatch): Promise<void> {
  try {
    const email = readAccountant(x.config).email ?? null;
    if (email) for (const r of jpkOpen(await x.load(), x.today())) await jpkMailNow(x.jpk, email, r.period!).asked;
  } catch { /* no books yet: at the next look */ }
}

/** A look now and each 15 minutes. */
export function watchJpk(x: JpkWatch, every = 15 * 60_000): Promise<void> {
  setInterval(() => void lookJpk(x), every).unref();
  return lookJpk(x);
}

export interface Teller { note: string; today: () => IsoDate; notify: (title: string, body: string) => void }

/** Tells one line: on the PC now, and first in the day's note for the phone. */
export const teller = (x: Teller) => (line: string): void => {
  const title = "Księgowość", day = x.today(), old = readNote(x.note), now = old?.day === day ? old : null;
  saveNote(x.note, { title, body: [line, ...(now ? [now.body] : [])].join("\n"), urgent: !!now?.urgent,
    ...(now?.actions ? { actions: now.actions } : {}) }, day);
  x.notify(title, line);
};

/** The note of a file that came. */
export const tellJpk = (x: Teller) => (period: string, m: JpkMail): void =>
  teller(x)(`JPK ${period}: plik z biura przyszedł i jest pobrany (${m.file.file}). Wyślij go: aplikacja > Terminy`);

/** A note on the PC's desktop; none without notify-send. */
export const pcNotify = (which: (cmd: string) => string | null = Bun.which, spawn: (cmd: string[]) => unknown = Bun.spawnSync) =>
  (title: string, body: string): void => { if (which("notify-send")) spawn(["notify-send", title, body]); };
