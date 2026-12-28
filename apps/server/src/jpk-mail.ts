// The month's JPK_V7M file from your accountant's e-mail ("JPK 1126", with jpk_v7m_2026-11-01_....xml), so the row in
// "Do zrobienia" can hand it to you (due-steps.ts). Read only, with gmail_mcp.py (ade-mail.ts gmailCli), in the
// background, each 15 minutes (jpk-watch.ts); what was found is kept in jpk-mail.json, the file in Dokumenty firmy.
// Your own reply to that e-mail with an attachment (the UPO) means the JPK is sent: it is looked for in the same looks,
// and at once when you open the row (jpkMailFresh).
// A month's file that is in Dokumenty firmy with no e-mail (made here from your books) counts as here too: nothing waits for the accountant.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addMonths, type Period } from "@ksiegowosc/domain";
import { type Gmail, hits } from "./ade-mail";
import { jpkRef, pdfText } from "./official-route";

export interface JpkMail { id: string; day: string; file: { folder: string; file: string }; answered?: string; /** Not from the accountant. */ own?: true }
export interface JpkMailDeps {
  /** jpk-mail.json: by period. */
  file: string;
  /** Dokumenty firmy (share/documents), the folder "firma" of the app. */
  documents: string;
  /** Pobrane on the PC: a new file goes there too, once. */
  downloads?: string;
  gmail: Gmail;
  /** Told once of each new file. */
  came?: (period: string, m: JpkMail) => void;
}

/** "2026-11" as the accountant's subject, "JPK 1126". */
export const jpkSubject = (p: string) => `JPK ${p.slice(5, 7)}${p.slice(2, 4)}`;

const readAll = (file: string): Record<string, JpkMail> => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Record<string, JpkMail> : {});

/** The month's file in Dokumenty firmy that no e-mail brought. */
function ownJpk(x: JpkMailDeps, period: string): JpkMail | null {
  const file = existsSync(x.documents) && readdirSync(x.documents).find((n) => /^jpk.*\.xml$/i.test(n) && n.includes(`${period}-01`));
  return file ? { id: "", day: statSync(join(x.documents, file)).mtime.toISOString().slice(0, 10), file: { folder: "firma", file }, own: true } : null;
}

/** What an earlier look found, else your own file; null: there is no file yet. */
export const jpkMailKnown = (x: JpkMailDeps, period: string): JpkMail | null => readAll(x.file)[period] ?? ownJpk(x, period);

/** The day of your e-mail to the accountant with an attachment after theirs came; with your own file, of the one named as the month's. */
async function repliedOn(x: JpkMailDeps, accountant: string, period: string, mail: JpkMail): Promise<string | undefined> {
  const what = mail.own ? `subject:"${jpkSubject(period)}" has:attachment` : `subject:JPK has:attachment after:${mail.day.replaceAll("-", "/")}`;
  return hits(await x.gmail(["search", `in:sent to:${accountant} ${what}`, "-n", "5"]))[0]?.day;
}

/** Asks Gmail for the month's file and your reply; null when it has not come yet. The subject may
 *  differ, so the file's own name decides. With your own file, your e-mail with the month's UPO is enough. */
export async function findJpkMail(x: JpkMailDeps, accountant: string, period: string): Promise<JpkMail | null> {
  const since = `${addMonths(period as Period, 1)}-01`.replaceAll("-", "/");
  for (const mail of hits(await x.gmail(["search", `from:${accountant} subject:JPK has:attachment after:${since}`, "-n", "10"]))) {
    const tmp = mkdtempSync(join(tmpdir(), "jpk-mail-"));
    try {
      await x.gmail(["save", mail.id, tmp, "--attachments"]);
      const xml = readdirSync(tmp).find((n) => /\.xml$/i.test(n) && n.includes(`${period}-01`));
      if (!xml) continue;
      mkdirSync(x.documents, { recursive: true });
      copyFileSync(join(tmp, xml), join(x.documents, xml));
      const found: JpkMail = { id: mail.id, day: mail.day, file: { folder: "firma", file: xml } }, answered = await repliedOn(x, accountant, period, found);
      return { ...found, ...(answered ? { answered } : {}) };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  const own = ownJpk(x, period);
  const answered = own && await repliedOn(x, accountant, period, own);
  return own && answered ? { ...own, answered } : null;
}

const SOON = 10 * 60_000; // under the watch's 15 minutes, so each of its looks asks
const tried = new Map<string, number>();
const keyOf = (x: JpkMailDeps, period: string) => `${x.file}|${period}`;
const keep = (x: JpkMailDeps, period: string, m: JpkMail) =>
  writeFileSync(x.file, `${JSON.stringify({ ...readAll(x.file), [period]: m }, null, 2)}\n`, { mode: 0o600 });

/** What is known now; unless the month is answered, it looks again behind, for the file (or a corrected one) and your reply. */
export function jpkMailNow(x: JpkMailDeps, accountant: string | null, period: string, now = Date.now()): { mail: JpkMail | null; asked?: Promise<void> } {
  const mail = jpkMailKnown(x, period), key = keyOf(x, period);
  if (!accountant || mail?.answered || now - (tried.get(key) ?? 0) < SOON) return { mail };
  tried.set(key, now);
  const asked = findJpkMail(x, accountant, period).then((m) => {
    if (!m) return;
    const before = readAll(x.file)[period];
    if (before?.id === m.id && before.answered) return; // your reply was found meanwhile (jpkMailFresh)
    keep(x, period, m);
    if (before?.id === m.id || m.answered) return;
    if (x.downloads && existsSync(x.downloads)) copyFileSync(join(x.documents, m.file.file), join(x.downloads, m.file.file));
    x.came?.(period, m);
  }).catch(() => {}); // no app password or no network: at a later look
  return { mail, asked };
}

const asking = new Map<string, Promise<void>>();

/** For the row you have open: asks Gmail now, for your reply (or, with no file yet, for the file), and waits up to `wait` ms
 *  for the answer. A slower one is kept for the next time. */
export async function jpkMailFresh(x: JpkMailDeps, accountant: string | null, period: string, wait = 8_000): Promise<JpkMail | null> {
  const { mail, asked } = jpkMailNow(x, accountant, period), key = keyOf(x, period);
  if (!accountant || mail?.answered) return mail;
  let look = mail ? asking.get(key) : asked;
  if (mail && !look) {
    look = repliedOn(x, accountant, period, mail).then((answered) => {
      const now = jpkMailKnown(x, period);
      if (answered && now?.id === mail.id) keep(x, period, { ...now, answered });
    }).catch(() => {}).finally(() => asking.delete(key)); // no network: at a later look
    asking.set(key, look);
  }
  if (look) await Promise.race([look, Bun.sleep(wait)]);
  return jpkMailKnown(x, period);
}

/** After you opened a ready e-mail: the next look asks Gmail at once. */
export const askAgain = () => tried.clear();

export interface JpkUpo { folder: string; file: string; ref: string }

/** The UPO of the month's JPK: a PDF the phone sent (Z telefonu), one in Dokumenty firmy, or one in the PC's Pobrane,
 * which is then copied to Dokumenty firmy. Only files newer than the month are read: no UPO comes before its end. */
export function jpkUpo(x: { documents: string; downloads?: string }, period: string, text: (pdf: string) => string = pdfText): JpkUpo | null {
  const since = Date.parse(`${addMonths(period as Period, 1)}-01`);
  const places = [["telefon", join(x.documents, "z-telefonu")], ["firma", x.documents], ...(x.downloads ? [["", x.downloads]] : [])] as [string, string][];
  for (const [folder, dir] of places) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((n) => /\.pdf$/i.test(n) && (folder || /upo/i.test(n)))) {
      const from = join(dir, file);
      if (statSync(from).mtimeMs < since) continue;
      let r = null;
      try { r = jpkRef(text(from)); } catch { /* not readable: skip */ }
      if (r?.period !== period) continue;
      if (folder) return { folder, file, ref: r.ref };
      const kept = `UPO-JPK-${period}.pdf`;
      copyFileSync(from, join(x.documents, kept));
      return { folder: "firma", file: kept, ref: r.ref };
    }
  }
  return null;
}
