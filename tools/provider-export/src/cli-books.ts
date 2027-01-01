// The cli.ts commands that read the newest snapshot: due, pay, pit36, pit28, pit36l, dra, remind, check.
import { saveCostNumbers } from "./cost-numbers";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addMonths, formatPln } from "@ksiegowosc/domain";
import { keyWarning, readToken } from "@ksiegowosc/xml/ksef-live";
import { monthCheck, readConfirmed, saveConfirmed } from "./check";
import type { Cli } from "./cli-deps";
import { readContract, snapshotInvoiceAlerts } from "./contract";
import { draFor } from "./dra";
import { draHtml } from "./dra-pdf";
import { dueRows, formatRows, openRows } from "./due";
import { formatPit36l, pit36lDryRun } from "./liniowy-dry";
import { formatTransfers, payIds, transfers } from "./pay";
import { pit36DryRun, pit36Ready } from "./pit36-dry";
import { formatPit28, pit28DryRun } from "./pit28-dry";
import { type SpisState, adeLetterNotes, isStale, pit11Note, pit36Note, remanentNote, ryczaltNote, reminders, signedRemanent, toolNotes, urgent } from "./remind";
import { formOf, readJson } from "./snapshot";
import { named } from "./tasks-today";
import { readSnapshot } from "./provider";
import { zusFormsCheck } from "./zus-check";

export async function due(c: Cli, arg?: string): Promise<void> {
  const { log, home } = c.d, dir = c.snapshot(), s = c.settings(), today = c.today(), inf = c.dues(dir);
  const rows = openRows(dueRows(await c.d.books(dir, s.firmStart), inf, s, today, Number(arg ?? 90)), today);
  log(`today ${today}; books from ${dir}\n${formatRows(rows)}`);
  if (rows.some((r) => r.check === "DIFF")) log("\nDIFF: our sum differs from the provider's; check before paying.");
  const zc = zusFormsCheck(readJson(dir, "account.json"), inf.zus, s, today);
  if (zc.length) log(`\nZWUA/ZUA sent? (indirect; eZUS has no API)\n${zc.map((z) => `${z.ok ? "ok  " : "WARN"} ${z.text}`).join("\n")}`);
  const bk = join(home, "data/ksiegowosc-backups");
  const last = existsSync(bk) ? readdirSync(bk).filter((n) => /^\d{8}T\d{6}Z\.tar\.zst\.age$/.test(n)).sort().at(-1) : undefined;
  const age = last ? (c.d.now().getTime() - Date.parse(last.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z.*/, "$1-$2-$3T$4:$5:$6Z"))) / 86_400_000 : Infinity;
  if (age > 2) log(`\nWARN backup: ${last ? `the newest is ${Math.floor(age)} days old` : "none yet"} (docs/backup.md)`);
  // Each closed month should have a passing run on the TEST servers (docs/test-month.md).
  const prev = addMonths(today.slice(0, 7), -1), tm = join(c.share, "test-month", prev);
  const passed = existsSync(tm) && readdirSync(tm).some((r) => existsSync(join(tm, r, "report.json")) && JSON.parse(readFileSync(join(tm, r, "report.json"), "utf8")).ok);
  if (!passed && today.slice(8) >= "03") log(`\nWARN test month: no passing run for ${prev} yet (bun tools/test-month/src/cli.ts run)`);
}

export async function pit36(c: Cli, arg?: string): Promise<void> {
  const log = c.d.log, dir = c.snapshot(), s = c.settings(), today = c.today();
  const year = Number(arg ?? Number(today.slice(0, 4)) - (today.slice(5, 7) === "12" ? 0 : 1));
  const d = pit36DryRun(await c.d.books(dir, s.firmStart), s, year, today, readContract(c.contract));
  const r = d.result, z = (g: number) => formatPln(g as never).padStart(12);
  const rated = d.guesses.filter((g) => g.source).map((g) => `${g.period} at the contract's ${formatPln(g.income)} zł (${g.source})`);
  log(`PIT-36 for ${year}: books to ${d.closedTo}${d.guessed ? `, ${d.guessed} month(s) guessed as a repeat of it` : ""}`
    + `${rated.length ? `; revenue of ${rated.join(", ")}` : ""}`);
  log(`gains      ${z(r.gains)}\nsocial ZUS ${z(r.socialZus)}${r.ikze ? `\nIKZE       ${z(r.ikze)}` : ""}\nbase       ${z(r.base)}\ntax        ${z(r.tax)}`);
  log(`advances   ${z(r.advances)}  (PIT-5 of the firm${d.jobs.length ? " + PIT-11" : ""})`);
  log(`${r.balance >= 0 ? "to pay    " : "refund    "} ${z(Math.abs(r.balance))}`);
  if (d.fullIkze) log(`\nWith the full IKZE cap of ${z(d.fullIkze.ikze).trim()} paid in by 31 Dec, the tax drops by ${z(r.tax - d.fullIkze.tax).trim()} zł (docs/legal/rozliczenie-roczne.md).`);
  if (!d.jobs.length && s.pit11From[year]) log(`\nNo PIT-11 sums yet for ${year}: add them to tax.json "jobs" once ${s.pit11From[year]} sends it.`);
}

export async function pit28or36l(c: Cli, cmd: string, arg?: string): Promise<void> {
  const dir = c.latest(), s = c.settings();
  if (!dir) throw new Error("no snapshot: run `cli.ts export` first");
  const today = c.today(), b = await c.d.books(dir, s.firmStart), y = Number(arg ?? today.slice(0, 4));
  c.d.log(cmd === "pit28" ? formatPit28(pit28DryRun(b, s, y, today)) : formatPit36l(pit36lDryRun(b, s, y, today)));
}

export async function pay(c: Cli, arg?: string): Promise<void> {
  const log = c.d.log, dir = c.snapshot(), s = c.settings(), today = c.today(), inf = c.dues(dir);
  const rows = openRows(dueRows(await c.d.books(dir, s.firmStart), inf, s, today, Number(arg ?? 45)), today);
  const ids = payIds(readSnapshot(join(dir, "account.json")), s);
  for (const w of ids.warnings) log(`WARNING: ${w}`);
  const ts = transfers(rows, ids);
  log(`today ${today}; transfers for the open dues (not yet paid in the provider)\n`);
  log(ts.length ? formatTransfers(ts) : "nothing to pay");
  if (rows.some((r) => r.check === "DIFF")) log("\nDIFF: a sum differs from the provider's; run `due` and check before paying.");
}

export async function dra(c: Cli, arg?: string): Promise<void> {
  const log = c.d.log, dir = c.snapshot(), s = c.settings(), today = c.today();
  const r = draFor(await c.d.books(dir, s.firmStart), readJson(dir, "zus_rows.json"), readJson(dir, "account.json"), s, today, arg);
  const out = join(c.share, "dra");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const file = join(out, `${r.period}.xml`);
  writeFileSync(file, r.xml, { mode: 0o600 });
  chmodSync(file, 0o600);
  const z = (g: number) => formatPln(g as never).padStart(10);
  log(`DRA for ${r.period} (books from ${dir})\nsocial     ${z(r.sums.social)}\nhealth     ${z(r.sums.health)}\nto pay     ${z(r.sums.toPay)}`);
  log(r.provider ? `provider   ${z(r.provider.sum)}  ${r.provider.same ? "same" : "DIFF: check before sending"}` : "provider   no row for this month");
  log(`saved to ${file}`);
  const pdf = file.replace(/\.xml$/, ".pdf");
  try {
    c.d.pdf(draHtml(r.xml), pdf);
    chmodSync(pdf, 0o600);
    log(`printed to ${pdf} (our print to check; eZUS gives the proof)`);
  } catch (e) {
    log(`no PDF print: ${(e as Error).message}`);
  }
  log(`${s.draFiledBy === "accountant" ? "Your accountant sends the DRA (tax.json draFiledBy): this one is only to check theirs." : "Import it in eZUS (Płatnik > Dokumenty > Importuj), check it there, then sign and send (docs/dra-kedu.md)."}`);
}

const readJsonOr = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {});

export async function remind(c: Cli, arg?: string): Promise<void> {
  const { log, err } = c.d, names = existsSync(c.data) ? readdirSync(c.data) : [];
  if (isStale(names, c.d.now().getTime())) {
    try {
      const out = join(c.data, c.stamp());
      await c.d.exportAll(c.d.client(), out, () => {});
      await saveCostNumbers(out, readToken(join(c.d.home, ".config/ksiegowosc/ksef-read-token")), () => c.settings().firmStart, c.d.now(), log);
    } catch (e) {
      err(`The provider not reachable (${(e as Error).message}); the note uses the last snapshot`);
    }
  }
  const dir = c.snapshot(), s = c.settings(), today = c.today();
  const books = await c.d.books(dir, s.firmStart);
  const tasks = c.d.tasks(); // the steps and the duties: only what the Tasks app has for today, or what is due today or late
  const lines = reminders(dueRows(books, c.dues(dir), s, today, 30), today, Number(arg ?? 5), tasks);
  const step = (line: string | null, key: RegExp) => void (line && named(line, key, tasks) && lines.push(line));
  lines.push(...toolNotes(c.share)); // bank link ends, a new 19% health cap (remind.ts)
  const key = keyWarning(readToken(join(c.d.home, ".config/ksiegowosc/ksef-read-token")), today); // 14 days before it ends
  if (key) lines.push(key);
  const spisAt = (y: number): SpisState => spisSent(c.d.home, y) ? "sent" : existsSync(join(c.share, "documents", signedRemanent(y))) ? "signed" : "none";
  step(remanentNote(today, spisAt, (y) => formOf(s, y) === "ryczalt12"), /^step Spis/); // 31 Dec till signed
  step(ryczaltNote(today, (y) => formOf(s, y) === "ryczalt12", readJsonOr(join(c.d.home, ".config/ksiegowosc/form-change.json"))[today.slice(0, 4)]), /^step Forma w /); // 1 Jan till 20 Feb while the year is not on ryczałt yet
  step(pit11Note(today, s), /^step PIT-11 /); // 15 Feb till another payer's PIT-11 is read
  step(pit36Note(today, (y) => pit36Ready(books, s, y, today), readJsonOr(join(c.d.home, ".config/ksiegowosc/pit36-filed.json"))), /^step PIT-36 za /); // 15 Feb to 30 Apr, once our PIT-36 is ready and not sent
  lines.push(...adeLetterNotes(today, join(c.share, "ade-mail.json"))); // a box letter's last 14 days before deletion
  lines.push(...snapshotInvoiceAlerts(dir, today, addMonths(today.slice(0, 7), -1), c.contract), ...(s.formWarnings ?? []));
  log(lines.length ? lines.join("\n") : "nothing due in the next days");
  if (lines.length && c.d.which("notify-send")) {
    c.d.spawn(["notify-send", "-u", urgent(lines) ? "critical" : "normal", "Księgowość: do zrobienia", [...lines, "Run: ksiegowosc month"].join("\n")]);
  }
  // The same note for the phone (phone-note.ts): the app fetches it itself a few times a day.
  if (lines.length) log(c.d.note({ title: "Księgowość: do zrobienia", body: lines.join("\n"), urgent: urgent(lines) }, today));
}

/** Whether the signed spis of `year` went to the accountant (its day in accountant.json, apps/server/src/accountant.ts). */
export function spisSent(home: string, year: number): boolean {
  try {
    const j = JSON.parse(readFileSync(join(home, ".config/ksiegowosc/accountant.json"), "utf8")) as { spis?: Record<string, unknown> };
    return typeof j.spis?.[String(year)] === "string";
  } catch {
    return false;
  }
}

export async function check(c: Cli, args: string[]): Promise<void> {
  const dir = c.snapshot(), s = c.settings(), today = c.today();
  const rows = dueRows(await c.d.books(dir, s.firmStart), c.dues(dir), s, today, 0);
  const file = join(c.d.home, ".config/ksiegowosc/checklist.json");
  const ok = args.at(-1) === "ok";
  const r = monthCheck(rows, today, readConfirmed(file), args.find((a) => a !== "ok"), ok);
  if (ok) saveConfirmed(file, r.confirmed);
  const m = args.find((a) => a !== "ok") ?? addMonths(today.slice(0, 7), -1);
  c.d.log([r.text, ...snapshotInvoiceAlerts(dir, `${addMonths(m, 1)}-01`, m, c.contract), ...(s.formWarnings ?? [])].join("\n"));
}
