// Fake data with the real shape (docs/test-month.md). Every name, tax number, address, line text, bank account and
// cost number is swapped for a made-up one; dates, sums, rates, counts and KSeF states stay as they are. So the
// test servers see a month that sums like ours but holds nothing of ours.
import { randomInt } from "node:crypto";
import type { IsoDate, Party, Purchase, Sale } from "@ksiegowosc/domain";
import type { Fa3Invoice } from "@ksiegowosc/xml";
import { fakeNip } from "@ksiegowosc/xml/ksef-xades";

export type Rand = (n: number) => number;
const defaultRand: Rand = (n) => randomInt(n);

/** CRC-8, polynomial 0x07, start 0: the check pair at the end of a KSeF number (it matches the real ones). */
export function crc8(s: string): string {
  let c = 0;
  for (const b of Buffer.from(s, "utf8")) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  return c.toString(16).toUpperCase().padStart(2, "0");
}

/** A made-up KSeF number of the right form: NIP-YYYYMMDD-12 hex-CRC-8. */
export function fakeKsefNumber(nip: string, day: IsoDate, rand: Rand = defaultRand): string {
  const hex = Array.from({ length: 12 }, () => "0123456789ABCDEF"[rand(16)]).join("");
  const body = `${nip}-${day.replace(/-/g, "")}-${hex}`;
  return `${body}-${crc8(body)}`;
}

/** The JPK schema wants a NIP whose 2nd and 3rd digits are not both 0; the MF test gate passes AuthData only
 *  when the NIP ends in an even digit (jpk-gate/src/cli.ts). One NIP that suits KSeF, the JPK and the gate. */
export function sellerNip(rand: Rand = defaultRand): string {
  for (;;) {
    const n = fakeNip(rand);
    if (Number(n[9]) % 2 === 0 && n.slice(1, 3) !== "00") return n;
  }
}

/** Same form, new content: each digit becomes a random digit, each letter a random capital. */
export function sameShape(id: string, rand: Rand = defaultRand): string {
  return id.replace(/\d/g, () => String(rand(10))).replace(/[A-Za-z]/g, () => String.fromCharCode(65 + rand(26)));
}

export const FAKE_SELLER = { name: "Jan Testowy (fikcyjny)", addressL1: "ul. Testowa 1, 00-001 Warszawa" };

/** One run's fake world: the same real party always maps to the same fake one. */
export class Faker {
  readonly nip: string;
  private parties = new Map<string, Party & { nip?: string }>();
  private costs = new Map<string, string>();
  constructor(private rand: Rand = defaultRand) { this.nip = sellerNip(rand); }

  party(p: Party): Party {
    const key = `${p.country}|${p.taxId ?? ""}|${p.name}`;
    let f = this.parties.get(key);
    if (!f) {
      const n = this.parties.size + 1;
      const taxId = !p.taxId ? undefined : p.country === "PL" ? fakeNip(this.rand) : sameShape(p.taxId, this.rand);
      f = { name: `Kontrahent ${n} (fikcyjny)`, country: p.country, ...(taxId ? { taxId } : {}) };
      this.parties.set(key, f);
    }
    return f;
  }

  sale(s: Sale, testKsefNumber?: string): Sale {
    const { number: _, ...k } = s.ksef;
    const number = s.ksef.number && (testKsefNumber ?? fakeKsefNumber(this.nip, s.ksef.assignedOn ?? s.issueDate, this.rand));
    return { ...s, buyer: this.party(s.buyer), ksef: number ? { ...k, number } : k };
  }

  purchase(p: Purchase): Purchase {
    const seller = this.party(p.seller);
    let number = this.costs.get(p.number);
    if (!number) this.costs.set(p.number, (number = `KOSZT/${this.costs.size + 1}/${p.issueDate.slice(0, 7)}`));
    const { number: kn, ...k } = p.ksef;
    const sellerId = seller.country === "PL" && seller.taxId ? seller.taxId : this.nip;
    return { ...p, number, seller, ksef: kn ? { ...k, number: fakeKsefNumber(sellerId, p.ksef.assignedOn ?? p.issueDate, this.rand) } : k };
  }

  /** The FA(3) input with our firm, the buyer, line texts, notes and bank swapped out. Sums and dates stay. */
  invoice(inv: Fa3Invoice, generatedAt: string): Fa3Invoice {
    // "IE123" splits into IE + 123, as the books do (to-domain.ts party), so both map to one fake buyer.
    const m = /^([A-Z]{2})(.+)$/.exec(inv.buyer.nip ?? "");
    const b = this.party({ name: inv.buyer.name, country: m ? m[1]! : inv.buyer.country, taxId: m ? m[2]! : inv.buyer.nip });
    const nip = b.taxId && (m ? m[1]! + b.taxId : b.taxId);
    return {
      ...inv, generatedAt, systemInfo: "ksiegowosc-test",
      seller: { nip: this.nip, name: FAKE_SELLER.name, country: "PL", addressL1: FAKE_SELLER.addressL1 },
      buyer: { name: b.name, country: inv.buyer.country, addressL1: "1 Test Street, 00000 Testville", ...(nip ? { nip } : {}) },
      lines: inv.lines.map((l, i) => ({ ...l, name: `Usługa testowa ${i + 1} / test service` })),
      notes: [{ key: "Uwagi", value: "Faktura testowa, dane fikcyjne / test invoice, fake data" }],
      payment: { ...inv.payment, account: "0".repeat(26), bankName: "Bank Testowy" },
    };
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The real values that must never reach a test server: our firm, each client and cost seller, line texts,
 *  notes and bank accounts. Short ones (under 5 chars) are left out, as they match by chance. */
export function realValues(invoices: any[], costs: any[], company?: Record<string, string>): string[] {
  const v: unknown[] = [...Object.values(company ?? {})];
  for (const i of invoices) {
    v.push(i.client_company_name, i.client_tax_code, i.client_street, i.client_city, i.client_first_name, i.client_last_name,
      i.notes, String(i.bank_account ?? "").replace(/^PL/, ""), i.seller_name, i.seller_tax_code, i.seller_street);
    for (const x of i.services ?? []) v.push(x.name);
  }
  for (const c of costs) v.push(c.seller_name, c.seller_tax_code, c.number);
  const out = v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter((x) => x.length >= 5);
  return [...new Set(out)];
}

/** How many real values the text holds. It returns only a count, so a log never shows them. */
export const leakCount = (text: string, real: string[]) => real.filter((r) => text.includes(r)).length;
