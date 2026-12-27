// The month's JPK_V7M file from your accountant's e-mail ("JPK 1126", with jpk_v7m_2026-11-01_....xml), so the row in
// "Do zrobienia" can hand it to you (due-steps.ts). Read only, with gmail_mcp.py (ade-mail.ts gmailCli), in the
// background, each 15 minutes till it is here (jpk-watch.ts); what was found is kept in jpk-mail.json, the file in Dokumenty firmy.
// Your own reply to that e-mail with an attachment (the UPO) means the JPK is sent.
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

/** Asks Gmail for the month's file and your reply; null when it has not come yet. The subject may
 *  differ, so the file's own name decides. With your own file, your e-mail with the month's UPO is enough. */
export async function findJpkMail(x: JpkMailDeps, accountant: string, period: string): Promise<JpkMail | null> {
  const since = (day: string) => `subject:JPK has:attachment after:${day.replaceAll("-", "/")}`;
  for (const mail of hits(await x.gmail(["search", `from:${accountant} ${since(`${addMonths(period as Period, 1)}-01`)}`, "-n", "10"]))) {
    const tmp = mkdtempSync(join(tmpdir(), "jpk-mail-"));
    try {
      await x.gmail(["save", mail.id, tmp, "--attachments"]);
      const xml = readdirSync(tmp).find((n) => /\.xml$/i.test(n) && n.includes(`${period}-01`));
      if (!xml) continue;
      mkdirSync(x.documents, { recursive: true });
      copyFileSync(join(tmp, xml), join(x.documents, xml));
      const [reply] = hits(await x.gmail(["search", `in:sent to:${accountant} ${since(mail.day)}`, "-n", "5"]));
      return { id: mail.id, day: mail.day, file: { folder: "firma", file: xml }, ...(reply ? { answered: reply.day } : {}) };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  const own = ownJpk(x, period);
  const [sent] = own ? hits(await x.gmail(["search", `in:sent to:${accountant} subject:"${jpkSubject(period)}" has:attachment`, "-n", "5"])) : [];
  return own && sent ? { ...own, answered: sent.day } : null;
}

const HOUR = 3_600_000, SOON = 10 * 60_000; // SOON: under the watch's 15 minutes, so each of its looks asks
const tried = new Map<string, number>();

/** What is known now; unless the month is answered, it looks again behind: often till the file
 *  is here, then once an hour for your reply (or a corrected file). */
export function jpkMailNow(x: JpkMailDeps, accountant: string | null, period: string, now = Date.now()): { mail: JpkMail | null; asked?: Promise<void> } {
  const mail = jpkMailKnown(x, period), key = `${x.file}|${period}`;
  if (!accountant || mail?.answered || now - (tried.get(key) ?? 0) < (mail ? HOUR : SOON)) return { mail };
  tried.set(key, now);
  const asked = findJpkMail(x, accountant, period).then((m) => {
    if (!m) return;
    const before = readAll(x.file);
    writeFileSync(x.file, `${JSON.stringify({ ...before, [period]: m }, null, 2)}\n`, { mode: 0o600 });
    if (before[period]?.id === m.id || m.answered) return;
    if (x.downloads && existsSync(x.downloads)) copyFileSync(join(x.documents, m.file.file), join(x.downloads, m.file.file));
    x.came?.(period, m);
  }).catch(() => {}); // no app password or no network: at a later look
  return { mail, asked };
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
