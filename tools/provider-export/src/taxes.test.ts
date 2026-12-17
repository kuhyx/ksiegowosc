import { expect, test } from "bun:test";
import type { DueRow } from "./due";
import { taxMonth } from "./taxes";
import { gr } from "@ksiegowosc/domain";

const NIP = "1111111111", ZUS_NRB = "73111111111111111111111111";
const ids = { nip: NIP, zusAccount: ZUS_NRB, warnings: [] };
const row = (kind: string, period: string, date: string, amount: number | undefined, status?: string, done = false, check: DueRow["check"] = "same"): DueRow =>
  ({ kind, period, date, what: `${kind} ${period}`, amount, check, provider: status ? { amount: amount ?? 0, status, done } : undefined }) as DueRow;
const zus = [{ period: "2026-11-01", social_amount_price: 0, health_amount_price: 79929, work_amount_price: 0 }];
const inf = { saf: [], pit: [], zus };

test("last month as the provider's Start shows it: ZUS paid with its parts, PIT and VAT drafts, so not booked", () => {
  const m = taxMonth([
    row("PIT-5", "2026-10", "2026-11-20", 52100, "paid", true),
    row("JPK_V7M", "2026-11", "2026-12-28", 0, "draft"),
    row("PIT-5", "2026-11", "2026-12-21", 52200, "draft"),
    row("ZUS", "2026-11", "2026-12-21", 79929, "paid", true),
    row("ZUS-forms", "2026-11", "2026-12-08", undefined),
  ], inf, ids, "2026-12-10");
  expect(m.period).toBe("2026-11");
  expect(m.booked).toBe(false);
  expect(m.total).toBe(gr(79929 + 52200));
  expect(m.items.map((i) => i.kind)).toEqual(["ZUS", "PIT", "VAT"]);
  const [z, p, v] = m.items;
  expect(z).toMatchObject({ paid: true, amount: 79929, parts: { social: 0, health: 79929, work: 0 } });
  expect(z!.transfer ?? p!.transfer).toBeUndefined();
  // 21 Dec 2026 is a Monday: shown as Friday the 18th; VAT's 28th (Monday) as the 23rd, past the 24th-27th days off.
  expect(p).toMatchObject({ paid: false, draft: true, due: "2026-12-21", payBy: "2026-12-18" });
  expect(v).toMatchObject({ amount: 0, due: "2026-12-28", payBy: "2026-12-23" });
});

test("booked and unpaid: each sum gets its transfer; a zero sum, a diff or no ids get none", () => {
  const rows = [row("PIT-5", "2026-11", "2026-12-21", 52200, "to_pay"), row("ZUS", "2026-11", "2026-12-21", 79929, "to_pay"),
    row("JPK_V7M", "2026-11", "2026-12-28", 0, "sent")];
  const m = taxMonth(rows, inf, ids, "2026-12-10");
  expect(m.booked).toBe(true);
  expect(m.items[0]!.transfer).toMatchObject({ to: "ZUS", account: ZUS_NRB, amount: 79929 });
  expect(m.items[1]!.transfer).toMatchObject({ to: "mikrorachunek", amount: 52200, tax: { symbol: "PIT" } });
  expect(m.items[2]!.transfer).toBeUndefined();
  expect(taxMonth(rows, inf, null, "2026-12-10").items.every((i) => !i.transfer)).toBe(true);
  const diff = taxMonth([row("PIT-5", "2026-11", "2026-12-21", 52200, "to_pay", false, "DIFF")], inf, ids, "2026-12-10");
  expect(diff.items[0]).toMatchObject({ diff: true });
  expect(diff.items[0]!.transfer).toBeUndefined();
});

test("no ZUS account: no ZUS transfer (the Przelewy tab says why); no provider: our own sums, booked, no parts", () => {
  const m = taxMonth([row("ZUS", "2026-11", "2026-12-21", 79929, "to_pay")], inf, { nip: NIP, warnings: [] }, "2026-12-10");
  expect(m.items[0]!.transfer).toBeUndefined();
  const own = taxMonth([row("ryczałt", "2026-11", "2026-12-21", 50000), row("ZUS", "2026-11", "2026-12-21", 90000),
    row("PIT-5L", "2026-11", "2026-12-21", undefined)], { saf: [], pit: [], zus: [] }, ids, "2026-12-10");
  expect(own.booked).toBe(true);
  expect(own.items[0]!.parts).toBeUndefined();
  expect(own.items[0]!.transfer).toMatchObject({ amount: 90000 });
  expect(own.items.map((i) => i.amount)).toEqual([gr(90000), gr(50000), null]);
  expect(own.total).toBe(gr(140000));
});

test("The provider's ZUS with a part missing counts it as 0", () => {
  const m = taxMonth([row("ZUS", "2026-11", "2026-12-21", 100, "paid", true)], { saf: [], pit: [], zus: [{ period: "2026-11-01" }] }, ids, "2026-12-10");
  expect(m.items[0]!.parts).toEqual({ social: gr(0), health: gr(0), work: gr(0) });
});
