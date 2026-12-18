// Allegro purchases: a made-up copy of the "Kupione" page (no real orders, names or sums).
import { expect, test } from "bun:test";
import { PAGE } from "./fake-allegro";
import { type Order, allegroSummary, groupOf, groups, mergeOrders, parseAllegro, repeats, sameThing } from "./allegro";

test("parseAllegro: day, title, sum and items; a cancelled order, a bad day and no sum are left out", () => {
  const o = parseAllegro(PAGE);
  expect(o.map((x) => [x.date, x.title, x.total])).toEqual([
    ["2026-12-03", "Klawiatura Testowa K100 USB", 55],
    ["2026-11-20", "Żel pod prysznic Test 500 ml oraz 1 inny produkt", 102],
    ["2025-10-02", "Żel pod prysznic Test 500 ml", 50],
    ["2024-06-16", "Laptop Testowy 15", 1999],
  ]);
  expect(o[1]!.items).toEqual([{ name: "Żel pod prysznic Test 500 ml", qty: 4, unit: 12 }, { name: "Klawiatura biurowa TESTA K100 czarna", qty: 3, unit: 18 }]);
  expect(parseAllegro("nothing here")).toEqual([]);
});

test("mergeOrders: a saved order not again, the same thing twice on a day kept twice; newest first", () => {
  const o = parseAllegro(PAGE);
  const m = mergeOrders(o.slice(1), [o[0]!, o[1]!, o[0]!]);
  expect(m.added).toBe(2); // two like orders on 3 Dec in one paste are two orders
  expect(m.orders.map((x) => x.date)).toEqual(["2026-12-03", "2026-12-03", "2026-11-20", "2025-10-02", "2024-06-16"]);
  expect(mergeOrders(m.orders, [o[0]!, o[0]!, o[1]!]).added).toBe(0); // the same page pasted again
});

test("groupOf and groups: the first group that fits, the rest in Inne; sums all time and in the last 12 months", () => {
  expect(groupOf("Klawiatura X")).toBe("Klawiatury");
  expect(groupOf("Harmonijka ustna")).toBe("Inne");
  const g = groups(parseAllegro(PAGE), "2026-12-18");
  expect(g.map((x) => [x.group, x.total, x.last12, x.n])).toEqual([
    ["Komputer, monitor, części", 1999, 0, 1], ["Klawiatury", 109, 109, 8], ["Higiena i kosmetyki", 98, 48, 8],
  ]);
});

test("sameThing: one model mark, or enough words shared; a size or unit is no model", () => {
  expect(sameThing("Klawiatura Testowa K100 USB", "KLAWIATURA biurowa TESTA K100")).toBe(true);
  expect(sameThing("Żel Test 500ml", "Szampon Inny 500ml")).toBe(false);
  expect(sameThing("Worki na śmieci Mocarz Flex 35L", "MOCARZ worki flex lawenda")).toBe(true);
  expect(sameThing("Worki na śmieci Mocarz", "Worki próżniowe Mocarz")).toBe(false);
});

test("repeats: listings of one thing on more than one day, with the unit price low, mean and high", () => {
  const r = repeats(parseAllegro(PAGE));
  expect(r).toEqual([
    { name: "Żel pod prysznic Test 500 ml", times: 2, qty: 8, total: 98, min: 12, avg: 12.25, max: 12.5, last: "2026-11-20" },
    { name: "Klawiatura Testowa K100 USB", times: 2, qty: 8, total: 109, min: 11, avg: 13.625, max: 18, last: "2026-12-03" },
  ].sort((a, b) => b.total - a.total));
});

test("allegroSummary: years, 24 months, the biggest, and the tips: a spread worth a word, the steady ones", () => {
  const orders: Order[] = [
    ...parseAllegro(PAGE),
    { date: "2026-01-05", title: "Kawa Testowa 1 kg", total: 30, items: [{ name: "Kawa Testowa 1 kg", qty: 1, unit: 30 }] },
    { date: "2026-02-05", title: "Kawa Testowa 1 kg", total: 90, items: [{ name: "Kawa Testowa 1 kg", qty: 1, unit: 90 }] },
    { date: "2026-03-05", title: "Kawa Testowa 1 kg", total: 30, items: [{ name: "Kawa Testowa 1 kg", qty: 1, unit: 30 }] },
  ];
  const s = allegroSummary(orders, "2026-12-18");
  expect([s.orders, s.total, s.from, s.to, s.last12]).toEqual([7, 2356, "2024-06-16", "2026-12-03", 307]);
  expect(s.years).toEqual([{ year: "2024", total: 1999, n: 1 }, { year: "2025", total: 50, n: 1 }, { year: "2026", total: 307, n: 5 }]);
  expect(s.months.length).toBe(24);
  expect([s.months[0], s.months.at(-1)]).toEqual([{ month: "2025-01", total: 0 }, { month: "2026-12", total: 55 }]);
  expect(s.biggest[0]).toEqual({ date: "2024-06-16", title: "Laptop Testowy 15", total: 1999 });
  // The keyboard (11 to 18 zł; 21 zł over 2.5 years) is worth a word; the coffee (3x the price: another pack) is not; the gel is steady.
  expect(s.tips).toEqual([
    { text: "Klawiatura Testowa K100 USB: 8 szt. po 11,00–18,00 zł. Po twojej najniższej cenie wyszłoby 21 zł taniej: kup kilka naraz, gdy cena spadnie.", year: 9 },
    { text: "1 rzeczy kupujesz regularnie blisko swojej najniższej ceny (np. Żel pod): tu niewiele da się urwać." },
  ]);
  const empty = allegroSummary([], "2026-12-18");
  expect([empty.orders, empty.from, empty.tips]).toEqual([0, "", []]);
});
