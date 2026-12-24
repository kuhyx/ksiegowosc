// What `bank spend` and the limits (`bank cap`) read under your HOME, for spend.ts and caps.ts (docs/spending.md).
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { formOf, latestSnapshot, readJson } from "@ksiegowosc/provider-export/snapshot";
import { type Group, type Rule, classify } from "./classify";
import { paths, readJ, settingsOf } from "./io";
import { type BankOp, mergeOps } from "./mbank";

/** The lines of each account (ops.json and the ones moved aside), with your name, the dues, the booked costs. */
export function spendData(home: string) {
  const P = paths(home);
  const byAcc = new Map<string, BankOp[]>();
  for (const f of existsSync(P.bank) ? readdirSync(P.bank).filter((n) => /^ops(-.+)?\.json$/.test(n)) : []) {
    const s = readJ(join(P.bank, f)) as { account?: string; ops: BankOp[] };
    byAcc.set(s.account ?? f, mergeOps(byAcc.get(s.account ?? f) ?? [], s.ops).ops);
  }
  const dir = latestSnapshot(P.snapshots);
  const arr = (f: string): any[] => (dir && existsSync(join(dir, f)) ? readJson(dir, f) : []);
  const dues = ["pit_rows.json", "zus_rows.json", "jpk_files.json"].flatMap(arr)
    .map((d) => ({ date: String(d.payment_date), amount: gr(Number(d.real_pay || d.payableSum || d.totalSum || d.taxDue || 0)) }))
    .filter((d) => d.amount > 0);
  const costs = arr("costs.json").map((c) => ({ seller: String(c.vendorName ?? ""), date: String(c.issue_date) }));
  const owners = existsSync(P.company) ? [String(readJ(P.company).name ?? "")] : [];
  const ops = [...byAcc.values()].flat();
  const year = ops.map((o) => o.date).sort().at(-1)?.slice(0, 4) ?? "";
  const form = existsSync(P.settings) ? formOf(settingsOf(home), year) : "";
  const rows: [Group, string, string?][] = existsSync(P.merchants) ? readJ(P.merchants) : [];
  const mine = rows.map(([group, words, name]): Rule => [group, new RegExp(words), name]);
  return { lines: classify(ops, owners, dues, mine), accounts: byAcc.size, costs, form };
}
