// The month's round (docs/dra-kedu.md): helpers kept pure for the tests.
import type { Transfer } from "@ksiegowosc/domain";

/**
 * The Polish bank QR code for a plain transfer (ZBP "standard 2D"): NIP|PL|account|grosze (6 digits)|name|title|||.
 * A bank app (mBank: Płatności > Skanuj kod) fills the transfer from it. Only for ZUS: a tax transfer needs the
 * tax form (Przelew podatkowy), which the QR code can't carry.
 */
export function transferQr(t: Transfer): string | undefined {
  if (t.to !== "ZUS" || t.tax) return undefined;
  const acc = t.account.replace(/\D/g, "");
  if (acc.length !== 26 || Number(t.amount) <= 0 || Number(t.amount) > 999999) return undefined;
  const title = t.title.replace(/[|]/g, " ").slice(0, 32);
  return `|PL|${acc}|${String(t.amount).padStart(6, "0")}|ZUS|${title}|||`;
}

/** A DRA the accountant filed, read from the text of eZUS's PDF (`pdftotext -layout`). Sums in grosze. */
export interface FiledDra { number: string; period: string; health: number; toPay: number }

// eZUS prints each digit in its own box: "7 9 9 , 2 9".
const AMOUNT = /(\d(?: \d)*) , (\d) (\d)/g;
const lastAmount = (line: string): number | undefined => {
  const m = [...line.matchAll(AMOUNT)].at(-1);
  return m ? Number(m[1]!.replace(/ /g, "") + m[2] + m[3]) : undefined;
};

export function parseFiledDra(text: string): FiledDra | undefined {
  const lines = text.split("\n");
  const id = text.match(/Identyfikator deklaracji[^\n]*\n[^\n]*?(\d) (\d)\s+(\d) (\d) \/ (\d) (\d) (\d) (\d)/);
  const vi = lines.findIndex((l) => /^\s*VI\. ZESTAWIENIE/.test(l));
  const ix = lines.findIndex((l) => /^\s*IX\. ZESTAWIENIE/.test(l));
  if (!id || vi < 0 || ix < 0) return undefined;
  const health = lastAmount(lines[vi + 1] ?? "");
  const payAt = lines.findIndex((l, i) => i > ix && /02\. Kwota do zapłaty/.test(l));
  const toPay = payAt < 0 ? undefined : lastAmount(lines[payAt + 1] ?? "");
  if (health === undefined || toPay === undefined) return undefined;
  const [, a, b, c, d, ...y] = id;
  return { number: a! + b!, period: `${y.join("")}-${c}${d}`, health, toPay };
}

/**
 * Where an eZUS DRA PDF goes in provider-manual: "Deklaracja rozliczeniowa ZUS DRA 01 10-2026.pdf" (the name eZUS
 * gives it) becomes zus-dra-2026-10-filed.pdf; a later number (a correction) keeps it: zus-dra-2026-10-02-filed.pdf.
 */
export function filedDraName(name: string): string | undefined {
  const m = name.match(/^Deklaracja rozliczeniowa ZUS DRA (\d\d) (\d\d)-(\d{4})(?: ?\(\d+\))?\.pdf$/);
  if (!m) return undefined;
  return `zus-dra-${m[3]}-${m[2]}${m[1] === "01" ? "" : `-${m[1]}`}-filed.pdf`;
}

/** One line: the filed DRA against ours for the same month. */
export function compareDra(f: FiledDra, ours: { health: number; toPay: number } | undefined, pln: (g: number) => string): string {
  const head = `${f.period} DRA nr ${f.number}: filed ${pln(f.toPay)}`;
  if (!ours) return `${head}, ours: can't count that month`;
  if (ours.toPay === f.toPay && ours.health === f.health) return `${head}, ours ${pln(ours.toPay)}  same`;
  return `${head}, ours ${pln(ours.toPay)}  DIFF (health filed ${pln(f.health)}, ours ${pln(ours.health)}): ask the accountant`;
}
