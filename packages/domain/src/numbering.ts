// Invoice numbers as the provider gives them: N/MM/YYYY, a count that starts again at 1 each month of issue
// (July 2026 had 1/07/2026 and 2/07/2026). Our own invoices go on from the provider's last number.
import type { IsoDate } from "./dates";

const NUM = /^(\d+)\/(\d{2})\/(\d{4})$/;

function parse(n: string) {
  const m = NUM.exec(n);
  if (!m) throw new Error(`invoice number not in the N/MM/YYYY form: ${n}`);
  return { n: Number(m[1]), month: `${m[3]}-${m[2]}` };
}

/** The next number for an invoice issued on `issueDate`, given every number used so far. */
export function nextInvoiceNumber(used: string[], issueDate: IsoDate): string {
  const month = issueDate.slice(0, 7);
  const max = Math.max(0, ...used.map(parse).filter((x) => x.month === month).map((x) => x.n));
  return `${max + 1}/${month.slice(5, 7)}/${month.slice(0, 4)}`;
}

/** Gaps and repeats in each month's count: each one needs a look before we issue more. */
export function numberingProblems(used: string[]): string[] {
  const by = new Map<string, number[]>();
  for (const x of used.map(parse)) by.set(x.month, [...(by.get(x.month) ?? []), x.n]);
  const out: string[] = [];
  for (const [month, ns] of [...by].sort()) {
    const s = [...ns].sort((a, b) => a - b);
    s.forEach((n, i) => {
      if (i && n === s[i - 1]) out.push(`${month}: number ${n} is used twice`);
      else if (n !== (i ? s[i - 1]! + 1 : 1)) out.push(`${month}: gap before number ${n}`);
    });
  }
  return out;
}
