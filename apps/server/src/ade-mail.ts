// The e-Doręczenia box from your Gmail, for when CEIDG cannot say (its public search down, no API key). Read only, with
// ~/.claude/scripts/gmail_mcp.py (IMAP with a Google app password; nothing gets marked read). edoreczenia.gov.pl's
// "Adres do e-Doręczeń został utworzony" gives the address and the day; Poczta Polska's mails naming that address say
// from when the box works ("eDoręczenie: Regulamin świadczenia usługi": "Gratulujemy aktywacji Skrzynki Doręczeń") and
// when letters came to it ("eDoręczenie: nowe przesyłki"). A letter left unopened counts as delivered 14 days after it
// came and is deleted after 180 (ustawa o doręczeniach elektronicznych), so the step shows the last day to open it.
// Once a day in the background, like ceidg-public.ts; the answer waits in a small file for GET /api/year-end.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** What Gmail said on day `at`: the firm's address, the day it was made, the day the box was activated, the days
 *  letters came; or why it could not tell. No `ade`: no such mail. */
export interface MailAde { at: string; ade?: string; created?: string; active?: string; letters?: Letter[]; error?: string; tried?: number }
/** A letter Poczta Polska wrote of: the day of its mail and the letter's number (PPSA-E-…), as the box names it. */
export interface Letter { day: string; id: string }

export const LETTER = /PPSA-E-[0-9a-f-]{36}/g;

/** Runs gmail_mcp.py with these arguments; its output. */
export type Gmail = (args: string[]) => Promise<string>;

interface Hit { id: string; day: string; subject: string }

export const ADE = /AE:PL-\d{5}-\d{5}-[A-Z]{5}-\d{2}/;

/** "Mon, 29 Jun 2026 23:30:00 +0000" -> "2026-06-30": the day in Warsaw. */
export const warsawDay = (date: string): string => {
  const t = new Date(date);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
};

/** The CLI's search list: "ID  Date", then indented "from …", maybe "to …", and "Subject  (thread N)". */
export function hits(out: string): Hit[] {
  return out.split(/\n(?=\d+ {2})/).flatMap((block) => {
    const [first = "", ...rest] = block.split("\n"), head = first.match(/^(\d+) {2}(.+)$/);
    if (!head) return [];
    const subject = rest.filter((l) => /^ {2}\S/.test(l) && !/^ {2}(from|to) /.test(l)).pop() ?? "";
    return [{ id: head[1]!, day: warsawDay(head[2]!), subject: subject.trim().replace(/\s+\(thread \d+\)$/, "") }];
  });
}

/** The firm's box: the first address made on or after `since` (the CEIDG-1 day: a private box can be older), else
 *  the newest; then what Poczta Polska wrote about it. */
export async function lookupMailAde(gmail: Gmail, since = ""): Promise<Omit<MailAde, "at">> {
  const made = hits(await gmail(["search", 'from:edoreczenia.gov.pl subject:"został utworzony"', "-n", "10"]));
  const pick = made.filter((h) => h.day >= since).pop() ?? made[0];
  const ade = pick && (await gmail(["read", pick.id])).match(ADE)?.[0];
  if (!ade) return {};
  const about = hits(await gmail(["search", `"${ade}"`, "-n", "50"]));
  const days = (re: RegExp) => [...new Set(about.filter((h) => re.test(h.subject)).map((h) => h.day))].sort();
  const [active] = days(/Regulamin świadczenia usługi/i), letters: Letter[] = [];
  for (const h of about.filter((x) => /nowe przesyłki/i.test(x.subject)).reverse()) { // Gmail lists the newest first
    for (const id of new Set((await gmail(["read", h.id])).match(LETTER))) letters.push({ day: h.day, id });
  }
  return { ade, created: pick.day, ...(active ? { active } : {}), ...(letters.length ? { letters } : {}) };
}

export const readMailAde = (file: string): MailAde | null => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as MailAde : null;

let running = false;
const HOUR = 3_600_000;
/** Asks Gmail once a day, or again an hour after an error (not while one ask runs), and keeps the answer in `file`. */
export async function refreshMailAde(file: string, today: string, gmail: Gmail, since = "", now = Date.now()): Promise<void> {
  const last = readMailAde(file);
  if (running || (last?.at === today && (!last.error || now - (last.tried ?? 0) < HOUR))) return;
  running = true;
  let out: MailAde;
  try {
    out = { at: today, ...await lookupMailAde(gmail, since) };
  } catch (e) {
    out = { at: today, error: (e as Error).message, tried: now };
  } finally {
    running = false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(out)}\n`);
}

/** For GET /api/year-end: the last answer kept in `file` now; a new ask starts in the background once a day. */
export function mailAdeNow(file: string, today: string, gmail: Gmail, since = ""): MailAde | null {
  void refreshMailAde(file, today, gmail, since);
  return readMailAde(file);
}

/** gmail_mcp.py run by python3; an error with its last line when it fails (no app password, no network). */
export const gmailCli = (script: string, python = "/usr/bin/python3"): Gmail => async (args) => {
  if (!existsSync(script)) throw new Error(`brak ${script}`);
  const p = Bun.spawn([python, script, ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`Gmail: ${err.trim().split("\n").pop() || `kod ${code}`}`);
  return out;
};
