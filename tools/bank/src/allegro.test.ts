// Allegro purchases: a made-up copy of the "Kupione" page (no real orders, names or sums).
import { expect, test } from "bun:test";
import { PAGE } from "./fake-allegro";
import { mergeOrders, parseAllegro } from "./allegro";

test("parseAllegro: day, title, sum and items; a cancelled order, a bad day and no sum are left out", () => {
  const o = parseAllegro(PAGE);
  expect(o.map((x) => [x.date, x.title, x.total])).toEqual([
    ["2026-12-03", "Produkt Testowy A", 50],
    ["2026-11-20", "Produkt Testowy B oraz 1 inny produkt", 100],
    ["2025-10-02", "Produkt Testowy B", 100],
    ["2024-06-16", "Produkt Testowy D", 1000],
  ]);
  expect(o[1]!.items).toEqual([{ name: "Produkt Testowy B", qty: 4, unit: 10 }, { name: "Produkt Testowy C", qty: 3, unit: 20 }]);
  expect(parseAllegro("nothing here")).toEqual([]);
  // the page as the extension reads it: a no-break space before zł, the details link in capitals
  const now = PAGE.replaceAll(" zł", "\u00a0zł").replaceAll("Szczegóły zakupu", "SZCZEGÓŁY ZAKUPU");
  expect(parseAllegro(now)).toEqual(o);
});

test("mergeOrders: a saved order not again, the same thing twice on a day kept twice; newest first", () => {
  const o = parseAllegro(PAGE);
  const m = mergeOrders(o.slice(1), [o[0]!, o[1]!, o[0]!]);
  expect(m.added).toBe(2); // two like orders on 3 Dec in one paste are two orders
  expect(m.orders.map((x) => x.date)).toEqual(["2026-12-03", "2026-12-03", "2026-11-20", "2025-10-02", "2024-06-16"]);
  expect(mergeOrders(m.orders, [o[0]!, o[0]!, o[1]!]).added).toBe(0); // the same page pasted again
});
