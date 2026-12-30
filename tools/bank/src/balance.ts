// What is on every account you linked, for any app that adds your money up (docs/bank.md). `bank fetch` asks for it after the
// lines: one more read-only call an account. The answer is one file a bank (main-balance.json, KEY-balance.json).
import { existsSync, rmSync } from "node:fs";
import { type EbAccount, type EnableBanking } from "./enable";
import { type Io, readJ, save } from "./io";

/** One account: grosze (or cents) in its own currency, and when the bank said so. */
export interface Balance { iban: string; currency: string; amount: number; at: string }
export interface Balances { bank: string; accounts: Balance[] }

/**
 * Writes the balances of `accounts` to `file`. It never throws, as the lines matter more: an account the bank did not answer
 * for keeps its last balance with the day of it, and one no longer linked goes.
 */
export async function readBalances(io: Io, eb: EnableBanking, bank: string, accounts: EbAccount[], file: string): Promise<void> {
  const had: Balance[] = existsSync(file) ? (readJ(file) as Balances).accounts : [], now: Balance[] = [], failed: string[] = [];
  for (const a of accounts) {
    try {
      const b = await eb.balance(a.uid);
      if (!b) throw new Error("no balance in the answer");
      now.push({ iban: a.iban, currency: b.currency ?? a.currency ?? "PLN", amount: b.amount, at: new Date(io.now()).toISOString() });
    } catch (e) {
      failed.push(`••${a.iban.slice(-4)} ${a.currency ?? ""}`.trim() + `: ${(e as Error).message.slice(0, 120)}`);
      const old = had.find((o) => o.iban === a.iban && (!a.currency || o.currency === a.currency));
      if (old) now.push(old);
    }
  }
  save(file, { bank, accounts: now } satisfies Balances);
  if (failed.length) io.log(`${bank}: no balance now for ${failed.join("; ")}`);
}

/** The bank is unlinked: its money is no longer known. */
export const dropBalances = (file: string) => rmSync(file, { force: true });
