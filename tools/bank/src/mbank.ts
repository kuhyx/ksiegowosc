// mBank statement import (docs/bank.md). mBank gives a free CSV of the account history (web: Historia ->
// Eksport/Pobierz zestawienie -> CSV; file aaaabbbb_yymmdd_hhmmss.csv). MT940 costs extra on a firm account
// and PDF statements are for people. The CSV has a preamble ("#Numer rachunku;", "#Waluta;", sums), then a
// header row of "#"-names, then the operations; ";"-separated, Windows-1250 or UTF-8, decimal comma,
// space as thousands separator, account numbers sometimes in single quotes. Layouts seen:
//   #Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji
//   #Data;#Data ksiegowania;#Opis operacji;#Tytul;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji
//   #Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;   (retail "Lista operacji", amount "-12,34 PLN")
// We map columns by name, so a new column or a new order does not break the import.
import { createHash } from "node:crypto";
import { type Grosze, parsePln } from "@ksiegowosc/domain";

export interface BankOp {
  /** Stable key: the same operation from two overlapping exports gets the same id. */
  id: string;
  date: string; // YYYY-MM-DD, the operation date
  booked?: string;
  kind: string; // "PRZELEW WYCHODZĄCY", "ZAKUP PRZY UŻYCIU KARTY", ...
  title: string;
  party: string; // sender or receiver
  account: string; // the other side's account, digits only ("" when none)
  amount: Grosze; // + in, - out
  currency: string;
  balance?: Grosze;
}

export interface Statement { account?: string; currency: string; ops: BankOp[] }

/** UTF-8 when the bytes are valid UTF-8, else Windows-1250 (what mBank's export uses). */
export function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1250").decode(bytes);
  }
}

/** Splits one ";" row; a field may sit in double quotes ("" inside stands for one quote). */
export function splitRow(line: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"', i++);
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ";") (out.push(cur), (cur = ""));
    else cur += ch;
  }
  out.push(cur);
  while (out.length && out.at(-1)!.trim() === "") out.pop();
  return out.map((s) => s.trim());
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L")
  .replace(/^#/, "").trim().toLowerCase();
const digits = (s: string) => s.replace(/['\s]/g, "").replace(/^PL/i, "");
const clean = (s: string) => s.replace(/^'+|'+$/g, "").replace(/\s+/g, " ").trim();

const COLS: Record<string, keyof BankOp | "skip"> = {
  "data operacji": "date", data: "date", "data ksiegowania": "booked", "opis operacji": "kind", tytul: "title",
  "nadawca/odbiorca": "party", "numer konta": "account", rachunek: "account", kwota: "amount", "saldo po operacji": "balance",
};

/** "-1 230,00", "1230,00 PLN", "-12.34" -> grosze and the currency named in the cell, if any. */
export function amountOf(cell: string): { amount: Grosze; currency?: string } {
  const m = /^(.*?)\s*([A-Z]{3})?$/.exec(cell.replace(/ /g, " ").trim())!;
  return { amount: parsePln(m[1]!), currency: m[2] };
}

export function parseMbankCsv(text: string): Statement {
  const lines = text.split(/\r?\n/);
  let account: string | undefined, currency = "PLN", head = -1;
  for (let i = 0; i < lines.length && head < 0; i++) {
    const row = splitRow(lines[i]!);
    const names = row.map(norm);
    if (names.includes("kwota") && (names.includes("data operacji") || names.includes("data"))) head = i;
    else if (/^#?numer rachunku|^#?rachunek$/.test(names[0] ?? "")) {
      const v = row[1] || splitRow(lines[i + 1] ?? "")[0] || "";
      if (/^\d{26}$/.test(digits(v))) account = digits(v);
    } else if (names[0] === "waluta") {
      const v = row[1] || splitRow(lines[i + 1] ?? "")[0] || "";
      if (/^[A-Z]{3}$/.test(v.trim())) currency = v.trim();
    }
  }
  if (head < 0) throw new Error("no mBank header row (#Data operacji ... #Kwota): is this the CSV export of the history?");
  const map = splitRow(lines[head]!).map((n) => COLS[norm(n)] ?? "skip");
  const ops: BankOp[] = [];
  const seen = new Map<string, number>();
  for (const line of lines.slice(head + 1)) {
    const row = splitRow(line);
    const get = (k: keyof BankOp) => { const i = map.indexOf(k); return i >= 0 ? row[i] ?? "" : ""; };
    const date = get("date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue; // sums and blank rows after the table
    const a = amountOf(get("amount"));
    const bal = get("balance");
    const op: Omit<BankOp, "id"> = {
      date, booked: /^\d{4}-\d{2}-\d{2}$/.test(get("booked")) ? get("booked") : undefined,
      kind: clean(get("kind")), title: clean(get("title")), party: clean(get("party")),
      account: /^\d{26}$/.test(digits(get("account"))) ? digits(get("account")) : "",
      amount: a.amount, currency: a.currency ?? currency, balance: bal ? amountOf(bal).amount : undefined,
    };
    // The key holds the fields that never change between exports, plus a count for twins on one day.
    const key = [op.date, op.amount, op.currency, op.kind, op.title, op.party, op.account, op.balance ?? ""].join("|");
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    ops.push({ id: createHash("sha256").update(`${key}|${n}`).digest("hex").slice(0, 16), ...op });
  }
  return { account, currency, ops };
}

/** Adds new ops to the store; returns the merged list (by date) and how many were new. */
export function mergeOps(store: BankOp[], add: BankOp[]): { ops: BankOp[]; added: number } {
  const ids = new Set(store.map((o) => o.id));
  const fresh = add.filter((o) => !ids.has(o.id));
  const ops = [...store, ...fresh].sort((a, b) => a.date.localeCompare(b.date));
  return { ops, added: fresh.length };
}
