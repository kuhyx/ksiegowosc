#!/usr/bin/env bun
// Bank statements (docs/bank.md): mBank CSV files, or any bank Enable Banking reaches (PSD2, read-only).
//   bun tools/bank/src/cli.ts link [BANK] [business|personal]  once: PSD2 access (BANK: mBank, UniCredit; enable.ts)
//   bun tools/bank/src/cli.ts switch [NUMBER | told]     move the firm's money off the provider's account, step by step
//   bun tools/bank/src/cli.ts unlink [NEXT]          ends the access, moves the lines aside (NEXT: the bank for the next link)
//   bun tools/bank/src/cli.ts fetch [quiet]          new lines over PSD2 (the daily timer runs it)
//   bun tools/bank/src/cli.ts import [FILE.csv ...]  no FILE: fetch when linked, else the newest mBank CSV in ~/Downloads (none fresh: opens mBank, waits)
//   bun tools/bank/src/cli.ts report [YYYY-MM]        taxes/ZUS paid, invoices paid, what does not add up
//   bun tools/bank/src/cli.ts sums                    money in and out per month
//   bun tools/bank/src/cli.ts spend [MONTHS] | spend find WORDS   where the money goes, what repeats, ideas to cut (docs/spending.md)
//   bun tools/bank/src/cli.ts cap [WORDS ZL | WORDS off]  monthly limits (e.g. cap zabka 250); fetch writes the note remind shows
//   bun tools/bank/src/cli.ts wait [WORDS [ZL] | WORDS bought | WORDS drop]  sleep on a buy; the morning note asks the next day
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { formatPln, gr, taxMicroAccount } from "@ksiegowosc/domain";
import { dueRows } from "@ksiegowosc/provider-export/due";
import { payIds } from "@ksiegowosc/provider-export/pay";
import { formOf, latestSnapshot, loadBooks, readJson } from "@ksiegowosc/provider-export/snapshot";
import { type Invoice, formatReport, mask, matchBank, monthSums } from "./match";
import { type BankOp, decode, mergeOps, parseMbankCsv } from "./mbank";
import { fetchCmd, linkCmd, unlinkCmd } from "./link-cli";
import { type Io, defaultIo, open, paths, readJ, save, settingsOf, today as todayOf } from "./io";
import { classify } from "./classify";
import { capNotes, capRows, findLines, formatCaps, formatSpend, spend } from "./spend";
import { type WaitList, emptyWait, formatWait, waitEdit, waitNotes } from "./wait";

/** mBank names its export aaaabbbb_yymmdd_hhmmss.csv; take the newest such file in Downloads. */
function newestExport(home: string): string | undefined {
  const dl = paths(home).downloads;
  if (!existsSync(dl)) return undefined;
  return readdirSync(dl).filter((n) => /^\d{8}_\d{6}_\d{6}\.csv$/i.test(n) || /mbank.*\.csv$/i.test(n))
    .map((n) => join(dl, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

/** For `spend`: the lines of each account (ops.json and the ones moved aside), with your name, the dues, the booked costs. */
function spendData(home: string) {
  const P = paths(home);
  const byAcc = new Map<string, BankOp[]>();
  for (const f of existsSync(P.bank) ? readdirSync(P.bank).filter((n) => /^ops(-.+)?\.json$/.test(n)) : []) {
    const s = readJ(join(P.bank, f)) as { account?: string; ops: BankOp[] };
    byAcc.set(s.account ?? f, mergeOps(byAcc.get(s.account ?? f) ?? [], s.ops).ops);
  }
  const dir = latestSnapshot(P.snapshots);
  const arr = (f: string): any[] => (dir && existsSync(join(dir, f)) ? readJson(dir, f) : []);
  const dues = ["income_taxes.json", "insurance_fees.json", "saf_v7_files.json"].flatMap(arr)
    .map((d) => ({ date: String(d.payment_date), amount: gr(Number(d.real_pay || d.to_pay_price || d.sum_amount_price || d.tax_to_pay_price || 0)) }))
    .filter((d) => d.amount > 0);
  const costs = arr("costs.json").map((c) => ({ seller: String(c.seller_name ?? ""), date: String(c.issue_date) }));
  const owners = existsSync(P.company) ? [String(readJ(P.company).name ?? "")] : [];
  const ops = [...byAcc.values()].flat();
  const year = ops.map((o) => o.date).sort().at(-1)?.slice(0, 4) ?? "";
  const form = existsSync(P.settings) ? formOf(settingsOf(home), year) : "";
  return { lines: classify(ops, owners, dues), accounts: byAcc.size, costs, form };
}

/** `bank cap` and the daily fetch: the limits of this month; the note for remind while one needs you, else none. */
function caps(io: Io, today: string, quiet: boolean): void {
  const P = paths(io.home), limits: Record<string, number> = existsSync(P.caps) ? readJ(P.caps) : {};
  const { lines } = spendData(io.home), rows = capRows(lines, limits, today);
  const notes = capNotes(rows, lines.map((l) => l.date).sort().at(-1) ?? "", today);
  if (notes.length) mkdirSync(dirname(P.capNote), { recursive: true, mode: 0o700 }), writeFileSync(P.capNote, `${notes.join("\n")}\n`, { mode: 0o600 });
  else rmSync(P.capNote, { force: true });
  if (!quiet) io.log(formatCaps(rows, today));
  for (const n of notes) io.log(n);
}

/** `bank wait` and the daily fetch: the list after an edit (args), and the note for remind while a night has passed. */
function waits(io: Io, args: string[], quiet: boolean): void {
  const P = paths(io.home);
  let list: WaitList = existsSync(P.wait) ? readJ(P.wait) : emptyWait();
  if (args.length) {
    const e = waitEdit(list, args, io.now());
    if (e.list !== list) save(P.wait, (list = e.list));
    io.log(e.said);
  }
  const notes = waitNotes(list, io.now());
  if (notes.length) mkdirSync(dirname(P.waitNote), { recursive: true, mode: 0o700 }), writeFileSync(P.waitNote, `${notes.join("\n")}\n`, { mode: 0o600 });
  else rmSync(P.waitNote, { force: true });
  if (!quiet && !args.length) io.log(formatWait(list, io.now()));
}

/** The exit code; an error throws (exit 1 with its message), as before. */
export async function run(argv: string[], io: Io = defaultIo()): Promise<number> {
  const [cmd, ...args] = argv;
  const BANK = paths(io.home).bank, STORE = paths(io.home).store;
  const today = todayOf(io.now());
  const load = (): { account?: string; ops: BankOp[] } => (existsSync(STORE) ? JSON.parse(readFileSync(STORE, "utf8")) : { ops: [] });
  if (cmd === "link") {
    await linkCmd(io, args).finally(io.closeInput);
    return 0;
  } else if (cmd === "switch") {
    // the move away from the provider's account, step by step (switch-cli.ts)
    return io.spawnSync(["bun", join(import.meta.dir, "switch-cli.ts"), ...args], { stdio: ["inherit", "inherit", "inherit"] }).exitCode ?? 0;
  } else if (cmd === "unlink") {
    await unlinkCmd(io, args[0]);
  } else if (cmd === "fetch") {
    waits(io, [], true); // first: a bank hiccup must not hide it
    await fetchCmd(io, args[0] === "quiet");
    caps(io, today, true);
  } else if (cmd === "import" &&!args.length && (await fetchCmd(io, true))) {
    io.log("next: ksiegowosc bank report");
  } else if (cmd === "import") {
    let newest = args.length ? undefined : newestExport(io.home);
    // No export from the last 12 hours: open mBank and wait (15 min) for the CSV to land in ~/Downloads.
    if (!args.length && io.stdoutTTY && (!newest || io.now() - statSync(newest).mtimeMs > 12 * 3600_000)) {
      io.log("mBank opens now: log in, Historia > Eksport > CSV, from the firm's first day (or the last import) to today.");
      io.log("Waiting for the file in ~/Downloads (15 min; Ctrl+C stops)...");
      open(io, "https://online.mbank.pl/");
      const start = io.now(), old = newest;
      while (io.now() - start < 15 * 60_000 && newestExport(io.home) === old) await io.sleep(2000);
      newest = newestExport(io.home);
      if (newest !== old) await io.sleep(1000); // let the browser finish writing it
    }
    const files = args.length ? args : [newest].filter((f): f is string => !!f);
    if (!files.length) throw new Error("no file: export the history as CSV in mBank (Historia -> Eksport -> CSV), then run again");
    mkdirSync(join(BANK, "raw"), { recursive: true, mode: 0o700 });
    let store = load();
    for (const f of files) {
      const st = parseMbankCsv(decode(readFileSync(f)));
      if (st.account && store.account && st.account !== store.account) {
        io.log(`! ${basename(f)} is for another account (${mask(st.account)}); kept apart is safer, so skipped`);
        continue;
      }
      const keep = join(BANK, "raw", `${today}-${basename(f)}`);
      copyFileSync(f, keep);
      chmodSync(keep, 0o600);
      const m = mergeOps(store.ops, st.ops);
      store = { account: store.account ?? st.account, ops: m.ops };
      io.log(`${basename(f)}: ${st.ops.length} lines, ${m.added} new (${st.ops[0]?.date ?? "-"} .. ${st.ops.at(-1)?.date ?? "-"})`);
    }
    writeFileSync(STORE, JSON.stringify(store, null, 1), { mode: 0o600 });
    io.log(`${store.ops.length} lines in ${STORE}; the copies of the files stay in ${join(BANK, "raw")}`);
    io.log("next: ksiegowosc bank report");
  } else if (cmd === "report") {
    const { ops } = load();
    if (!ops.length) throw new Error("no bank data: run `import` first");
    const dir = latestSnapshot(paths(io.home).snapshots);
    if (!dir) throw new Error("no provider snapshot: run `bun tools/provider-export/src/cli.ts export` first");
    const s = settingsOf(io.home);
    const inf = { saf: readJson(dir, "saf_v7_files.json"), pit: readJson(dir, "income_taxes.json"), zus: readJson(dir, "insurance_fees.json") };
    const dues = dueRows(await loadBooks(dir, s.firmStart), inf, s, today, 0).map((r) => ({ ...r, providerDone: r.provider?.done }));
    const ids = payIds(readJson(dir, "account.json"), s);
    const invoices: Invoice[] = readJson(dir, "invoices.json").filter((i: any) => i.status !== "draft").map((i: any) => ({
      number: String(i.number), gross: gr(Number(i.gross_price)), currency: i.currency ?? "PLN", date: i.invoice_date,
      status: i.status, paidDate: i.paid_date ?? undefined,
    }));
    const r = matchBank(ops, { taxAccount: taxMicroAccount(ids.nip), zusAccount: ids.zusAccount, dues, invoices, today });
    const month = args[0];
    if (month) {
      r.paid = r.paid.filter((p) => p.op.date.startsWith(month));
      r.received = r.received.filter((p) => p.op.date.startsWith(month));
      r.warnings = r.warnings.filter((w) => w.includes(month));
    }
    io.log(formatReport(r));
    return r.warnings.length ? 1 : 0;
  } else if (cmd === "spend") {
    const x = spendData(io.home);
    if (!x.lines.length) throw new Error("no bank data: run `import` first");
    if (args[0] === "find") io.log(findLines(x.lines, args.slice(1).join(" ")));
    else io.log(formatSpend(spend({ ...x, months: Number(args[0]) || 12 }), x.accounts));
  } else if (cmd === "cap") {
    const P = paths(io.home), limits: Record<string, number> = existsSync(P.caps) ? readJ(P.caps) : {};
    const last = args.at(-1) ?? "", words = args.slice(0, -1).join(" ").trim().toLowerCase();
    if (args.length && (!words || (last !== "off" && !(Number(last) > 0)))) throw new Error("usage: bank cap WORDS ZL (a sum over 0) | bank cap WORDS off");
    if (last === "off") delete limits[words];
    else if (words) limits[words] = Number(last);
    if (args.length) save(P.caps, limits), io.log(last === "off" ? `no limit for ${words} now` : `limit: ${words} ${last} zł a month`);
    caps(io, today, false);
  } else if (cmd === "wait") {
    waits(io, args, false);
  } else if (cmd === "sums") {
    for (const m of monthSums(load().ops)) io.log(`${m.month}  ${m.currency}  in ${formatPln(m.in).padStart(11)}  out ${formatPln(m.out).padStart(11)}  (${m.n} lines)`);
  } else {
    io.error("usage: cli.ts link [BANK] [business|personal] | switch [NUMBER|told] | unlink [NEXT] | fetch [quiet] | import [FILE.csv ...] | report [YYYY-MM] | sums | spend [MONTHS] | spend find WORDS | cap [WORDS ZL|WORDS off] | wait [WORDS [ZL]|WORDS bought|WORDS drop]");
    return 2;
  }
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
