/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gr, taxMicroAccount } from "@ksiegowosc/domain";
import { type DueRow, dueRows, formatRows, nothingToPay, openRows, toPay } from "./due";
import { payIds } from "./pay";
import { pit36lDryRun } from "./liniowy-dry";
import { pit28DryRun } from "./pit28-dry";
import { pit36DryRun } from "./pit36-dry";
import { latestSnapshot, readJson } from "./snapshot";
import { purchaseFromProvider, saleFromProvider } from "./to-domain";

const row = (date: string, done?: boolean): DueRow =>
  ({ date, kind: "ZUS", what: "", check: "", ...(done === undefined ? {} : { provider: { amount: gr(0), status: "", done } }) });

test("toPay: the provider's sum, ours while its month is a draft; an advance of 0 leaves the list, a JPK of 0 stays", () => {
  const r = (kind: string, ours?: number, theirs?: number, status = "unpaid") => ({ date: "2026-12-21", kind, what: "", check: "",
    ...(ours === undefined ? {} : { amount: gr(ours) }), ...(theirs === undefined ? {} : { provider: { amount: gr(theirs), status, done: false } }) }) as DueRow;
  expect([r("ZUS", 5), r("ZUS", 5, 7), r("ZUS", 5, 0, "draft"), r("ZUS", undefined, 0, "draft")].map(toPay) as unknown[]).toEqual([5, 7, 5, undefined]);
  const rows = [r("PIT-5", 0), r("PIT-5L", 9, 0), r("ryczałt", 0), r("JPK_V7M", 0), r("PIT-5", 0, 3), r("PIT-5")];
  expect(rows.map(nothingToPay)).toEqual([true, true, true, false, false, false]);
  expect(openRows(rows, "2026-12-07")).toEqual(rows.slice(3));
});

test("openRows keeps what comes next and what the provider has not closed", () => {
  const r = openRows([row("2026-11-20", true), row("2026-11-20", false), row("2026-11-25"), row("2026-12-21")], "2026-12-07");
  expect(r.map((x) => [x.date, x.provider?.done])).toEqual([["2026-11-20", false], ["2026-12-21", undefined]]);
});


const settings = { taxOffice: "0202", firmStart: "2026-02-02", sickness: false, cut: {}, pit11From: { 2026: "Przykład Sp. z o.o." }, jobs: {} as Record<string, any[]> };

// Made-up books, no snapshot needed: one invoice of 10,000 zł a month from February 2026.
describe("dues from made-up books", () => {
  const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
    buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" as const } });
  const ps: string[] = [];
  for (let y = 2026, m = 2; y < 2027 || m <= 11; m === 12 ? (y++, m = 1) : m++) ps.push(`${y}-${String(m).padStart(2, "0")}`);
  const books = { sales: ps.map(sale), buys: [] };
  const base = { ...settings, pit11From: {}, form: { 2027: "ryczalt12" as const } };
  const li = { ...base, form: { 2027: "liniowy" as const } };
  const none = { saf: [], pit: [], zus: [] };

  test("skala, then ryczałt or 19%: the yearly forms follow the form of each year", () => {
    const rows = [...dueRows(books, none, base, "2027-12-05", 200), ...dueRows(books, none, li, "2027-12-05", 200)];
    const kinds = new Set(rows.map((r) => r.kind));
    for (const k of ["PIT-5", "ryczałt", "PIT-5L", "PIT-36", "PIT-28", "PIT-36L", "ZUS-health-year", "tax-form"]) expect(kinds).toContain(k as never);
    expect(rows.find((r) => r.kind === "PIT-36L")!.what).toContain("cli.ts pit36l 2027");
    expect(rows.find((r) => r.kind === "PIT-36")!.what).toContain("JPK_PKPIR");
    expect(rows.find((r) => r.kind === "PIT-28")!.what).toContain("JPK_EWP");
    expect(rows.find((r) => r.kind === "tax-form")!.what).toContain("the provider now runs");
    expect(rows.find((r) => r.kind === "ZUS-health-year" && r.what.includes("whole year"))).toBeDefined();
    expect(rows.find((r) => r.kind === "PIT-5L" && r.period === "2027-12")!.what).toBe("pay the 19% advance for 2027-12 (after the month closes)");
  });

  test("the app's Polish (apps/app/lib/pl.dart) knows each text the server sends: one of each shape is in its test file", () => {
    // A new or changed text fails here: put it in apps/app/test/server_texts.json, and its Polish in pl.dart.
    const pl = { ...settings, pit11From: { 2026: "Przykład Sp. z o.o." } };
    // From July 2027: ulga na start ends with December, so the accountant's year-end e-mail asks for the ZUS forms.
    const sets = [pl, { ...pl, draFiledBy: "accountant" }, { ...pl, draFiledBy: "accountant", firmStart: "2027-07-01" }, base, li] as any[];
    const seen = new Map<string, string>();
    // One month with VAT to pay; the made-up books alone have none.
    const vat = { saf: [{ period: "2026-02-01", taxDue: 100, status: "unpaid" }], pit: [], zus: [] };
    const rows = ["2026-12-07", "2027-12-05"].flatMap((t) => sets.flatMap((s) => [none, vat].flatMap((i) => dueRows(books, i, s, t, 1200))));
    for (const r of rows) {
      const k = r.what.replace(/\d/g, "9");
      if (!seen.has(k)) seen.set(k, r.what);
    }
    const acc = { firm: { tax_id: "1111111111" }, taxSetup: { zusAccountNo: taxMicroAccount("1111111111") } };
    const warn = payIds(acc, { ...settings, zusAccount: taxMicroAccount("1234563218") } as any).warnings;
    const file = JSON.parse(readFileSync(new URL("../../../apps/app/test/server_texts.json", import.meta.url), "utf8"));
    expect([...seen.values(), ...warn].sort()).toEqual(file.due);
  });

  test("the running month on ryczałt and on skala gets its tax row with no sum", () => {
    const ry = dueRows(books, none, base, "2027-03-05", 60).find((r) => r.period === "2027-03" && r.kind === "ryczałt")!;
    expect([ry.what, ry.amount]).toEqual(["pay ryczałt for 2027-03 (after the month closes)", undefined]);
    const sk = dueRows(books, none, base, "2026-09-05", 60).find((r) => r.period === "2026-09" && r.kind === "PIT-5")!;
    expect(sk.amount).toBeUndefined();
  });

  test("The provider's rows side by side: same, DIFF, nothing to compare; JPK done once sent and paid", () => {
    const today = "2026-12-07", ours = dueRows(books, none, base, today, 60);
    const amt = (kind: string, p: string) => ours.find((r) => r.kind === kind && r.period === p)!.amount!;
    const inf = {
      saf: [{ period: "2026-10-01", taxDue: amt("JPK_V7M", "2026-10"), sentState: "sent", status: "unpaid" },
        { period: "2026-12-01", taxDue: 0, status: "draft" }],
      pit: [{ period: "2026-10-01", payableSum: amt("PIT-5", "2026-10") + 100, status: "unpaid" }],
      zus: [{ period: "2026-10-01", totalSum: amt("ZUS", "2026-10"), status: "paid" }],
    };
    const rows = dueRows(books, inf, base, today, 60);
    const r = (kind: string, p: string) => rows.find((x) => x.kind === kind && x.period === p)!;
    expect([r("JPK_V7M", "2026-10").check, r("JPK_V7M", "2026-10").provider!.done]).toEqual(["same", amt("JPK_V7M", "2026-10") === 0]);
    expect([r("PIT-5", "2026-10").check, r("PIT-5", "2026-10").provider]).toEqual(["DIFF", { amount: gr(amt("PIT-5", "2026-10") + 100), status: "unpaid", done: false }]);
    expect([r("ZUS", "2026-10").check, r("ZUS", "2026-10").provider!.done]).toEqual(["same", true]);
    expect([r("JPK_V7M", "2026-12").check, r("JPK_V7M", "2026-12").provider!.status]).toEqual(["", "draft"]);
    expect(r("ZUS", "2026-11").check).toBe("");

    const text = formatRows([r("PIT-5", "2026-10"), r("JPK_V7M", "2026-12"), r("ZUS", "2026-11")]).split("\n");
    expect(text[0]).toMatch(/^2026-11-20  PIT-5 +2026-10 +[\d.]+  provider +[\d.]+ unpaid DIFF    pay PIT-5 advance for 2026-10$/);
    expect(text[1]).toContain("provider         0.00 draft ");
    expect(text[2]).toMatch(/2026-11 +[\d.]+ {41}send DRA/);
  });
});
