// The Oszczędzanie tab's answer, from a temp home with made-up lines, limits, a wait list, orders and notes.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PAGE } from "./fake-allegro";
import { allegroNote, importAllegro, savings } from "./savings";

const NOW = Date.parse("2026-12-18T09:00:00Z");
const home = () => mkdtempSync(join(tmpdir(), "ks-sav-"));
const put = (h: string, f: string, v: unknown) => (mkdirSync(dirname(join(h, f)), { recursive: true }), writeFileSync(join(h, f), typeof v === "string" ? v : JSON.stringify(v)));
const op = (id: string, date: string, zl: number, title: string) =>
  ({ id, date, kind: "ZAKUP", title, party: "", account: "", amount: Math.round(zl * 100), currency: "PLN" });

test("savings: nothing saved gives an empty tab", () => {
  expect(savings(home(), NOW)).toEqual({ today: "2026-12-18", bank: null, caps: [], wait: { items: [], dropped: 0, saved: 0 }, allegro: null, notes: [] });
});

test("savings: the bank by month and group, repeats and ideas in Polish; limits, the wait list, orders and your notes", () => {
  const h = home();
  const zabka = (id: string, d: string) => op(id, d, -20, "ZABKA Z1 K.1 ZAKUP PRZY UŻYCIU KARTY");
  const phone = (id: string, d: string) => op(id, d, -50, "ORANGE.PL ZAKUP PRZY UŻYCIU KARTY");
  put(h, ".local/share/ksiegowosc/bank/ops.json", { account: "PL1", ops: [
    zabka("a", "2026-10-02"), zabka("b", "2026-11-02"), zabka("c", "2026-12-02"), op("r", "2026-12-03", 5, "ZABKA Z1 ZWROT"),
    phone("p1", "2026-10-05"), phone("p2", "2026-11-05"), phone("p3", "2026-12-05"), op("i", "2026-12-06", 1000, "income", ),
  ] });
  put(h, ".config/ksiegowosc/caps.json", { zabka: 30 });
  put(h, ".config/ksiegowosc/wait.json", { items: [{ what: "buty", zl: 300, at: NOW - 86_400_000 }, { what: "kubek", at: NOW - 3600_000 }], dropped: [{ what: "jeans", zl: 229, at: 0 }] });
  put(h, ".config/ksiegowosc/savings.json", { notes: [{ title: "Telefon", text: "jedna linia mniej", save: "810 zł/rok" }, { title: "Bez kwoty", text: "x" }, { title: 1 }] });
  importAllegro(h, PAGE);
  const s = savings(h, NOW);
  const b = s.bank!;
  expect([b.from, b.to, b.accounts, b.totals.spent]).toEqual(["2026-10-02", "2026-12-06", 1, 205]);
  expect(b.monthly.length).toBe(12);
  expect(b.monthly.at(-1)).toEqual({ month: "2026-12", total: 65, parts: [{ label: "Telefon i internet", zl: 50 }, { label: "Żabka i sklepy osiedlowe", zl: 15 }, { label: "Pozostałe", zl: 0 }] });
  expect(b.monthly[0]).toEqual({ month: "2026-01", total: 0, parts: [{ label: "Telefon i internet", zl: 0 }, { label: "Żabka i sklepy osiedlowe", zl: 0 }, { label: "Pozostałe", zl: 0 }] });
  expect(b.groups.map((g) => [g.label, g.share])).toEqual([["Telefon i internet", 73], ["Żabka i sklepy osiedlowe", 27]]);
  expect(b.payees[0]).toEqual({ payee: "ORANGE", label: "Telefon i internet", year: expect.any(Number), n: 3 });
  expect(b.repeats[0]).toMatchObject({ payee: "ORANGE", month: 50, year: 600, months: 3, stopped: false, rise: null });
  expect(b.ideas.map((i) => i.text).join("\n")).toContain("sklepy osiedlowe:");
  expect(s.caps).toEqual([{ words: "zabka", limit: 30, spent: 15, n: 1, pace: expect.any(Number) }]);
  expect(s.wait).toEqual({ items: [{ what: "buty", zl: 300, since: "2026-12-17", ready: true }, { what: "kubek", zl: null, since: "2026-12-18", ready: false }], dropped: 1, saved: 229 });
  expect(s.allegro!.orders).toBe(4);
  expect(s.notes).toEqual([{ title: "Telefon", text: "jedna linia mniej", save: "810 zł/rok" }, { title: "Bez kwoty", text: "x" }]);
});

test("savings: a notes file with no list; a rise shows the old month", () => {
  const h = home();
  put(h, ".config/ksiegowosc/savings.json", "null");
  put(h, ".config/ksiegowosc/company.json", { name: "Jan Testowy" });
  put(h, ".local/share/ksiegowosc/provider/2026-12-01/income_taxes.json", [{ payment_date: "2026-11-20", real_pay: 100 }]);
  put(h, ".local/share/ksiegowosc/provider/2026-12-01/costs.json", [{ seller_name: "X", issue_date: "2026-11-01" }]);
  expect(savings(h, NOW).notes).toEqual([]);
  const months = ["01", "02", "03", "04", "05", "06", "07"];
  put(h, ".local/share/ksiegowosc/bank/ops.json", { ops: months.map((m, i) => op(m, `2026-${m}-05`, i < 3 ? -100 : -120, "NETFLIX.COM ZAKUP PRZY UŻYCIU KARTY")) });
  expect(savings(h, NOW).bank!.repeats[0]).toMatchObject({ payee: "NETFLIX", rise: 100, stopped: false });
});

test("importAllegro: new orders added once, saved private; a page with none is an error", () => {
  const h = home();
  expect(importAllegro(h, PAGE)).toEqual({ found: 4, added: 4, orders: 4 });
  expect(importAllegro(h, PAGE)).toEqual({ found: 4, added: 0, orders: 4 });
  expect(statSync(join(h, ".local/share/ksiegowosc/allegro/orders.json")).mode & 0o777).toBe(0o600);
  expect(() => importAllegro(h, "hello")).toThrow(/no Allegro orders/);
});

test("allegroNote: none with no orders or a paste within 30 days; then a line in the note; a paste removes it", () => {
  const h = home(), note = join(h, ".local/share/ksiegowosc/allegro/note.txt"), orders = join(h, ".local/share/ksiegowosc/allegro/orders.json");
  const now = NOW, at = (t: number) => utimesSync(orders, new Date(t), new Date(t));
  expect(allegroNote(h, now)).toBeUndefined();
  importAllegro(h, PAGE);
  at(now);
  expect(allegroNote(h, now + 30 * 86_400_000)).toBeUndefined();
  expect(existsSync(note)).toBe(false);
  expect(allegroNote(h, now + 31 * 86_400_000)).toMatch(/^allegro: no new orders for 31 days \(Helium logged out of Allegro\?\); log in there, or Oszczędzanie tab: "Otwórz Allegro"/);
  expect(readFileSync(note, "utf8")).toMatch(/31 days .*\n$/);
  expect(statSync(note).mode & 0o777).toBe(0o600);
  at(now - 40 * 86_400_000);
  importAllegro(h, PAGE);
  expect(existsSync(note)).toBe(false);
});
