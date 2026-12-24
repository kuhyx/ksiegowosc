// GET /api/balance: the cash on the firm's bank account, like the bank card on the provider's "Start". Read-only: it reads
// the operations `ksiegowosc bank` already saved (~/.local/share/ksiegowosc/bank/ops.json) and asks the bank nothing.
// The balance is the one after the newest operation that carries it; none saved gives { balance: null }.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import type { BankOp } from "@ksiegowosc/bank/mbank";

export interface Balance { balance: number | null; date: string | null; currency: string | null; ops: number }

/** The balance after the newest operation that has one (on a tie, the later one in the file). */
export function balanceOf(ops: BankOp[]): Balance {
  let best: BankOp | undefined;
  for (const o of ops) if (o.balance !== undefined && (!best || o.date >= best.date)) best = o;
  return best ? { balance: best.balance!, date: best.date, currency: best.currency, ops: ops.length } : { balance: null, date: null, currency: null, ops: ops.length };
}

/** ops.json of the bank folder: `ksiegowosc bank` saves { account, ops } (a bare list is read too); a missing or broken file counts as no operations. */
export function readOps(dir: string): BankOp[] {
  const f = join(dir, "ops.json");
  if (!existsSync(f)) return [];
  try {
    const v = JSON.parse(readFileSync(f, "utf8"));
    const ops = Array.isArray(v) ? v : v?.ops;
    return Array.isArray(ops) ? ops : [];
  } catch {
    return [];
  }
}

export function balanceRoute(app: Hono, dir: string | undefined): void {
  app.get("/api/balance", (c) => c.json(balanceOf(dir ? readOps(dir) : [])));
}
