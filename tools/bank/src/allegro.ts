// Allegro purchases (docs/spending.md): Allegro has no API for what you bought, so the extension allegro-ext (or you) copies
// the page allegro.pl/moje-allegro/zakupy/kupione (Ctrl+A, Ctrl+C after "Pokaż więcej" to the end) and hands it over.
// parseAllegro reads the orders from that text; mergeOrders adds the new ones.

export interface Item { name: string; qty: number; unit: number }
export interface Order { date: string; title: string; total: number; items: Item[] }

const MONTH: Record<string, number> = { sty: 1, lut: 2, mar: 3, kwi: 4, maj: 5, cze: 6, lip: 7, sie: 8, wrz: 9, "paź": 10, lis: 11, gru: 12 };
const zl = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

/** The orders in the copied page, newest first as Allegro shows them; a cancelled one ("Zakup anulowany") is left out. */
export function parseAllegro(text: string): Order[] {
  // The page may say "12,34\u00a0zł" and "SZCZEGÓŁY ZAKUPU" (capitals by CSS, which innerText keeps)
  const parts = text.replace(/[\u00a0\u202f]/g, " ").split("Zaznacz zakup: ").slice(1);
  const orders: Order[] = [];
  for (const p of parts) {
    const [body = "", after = ""] = p.split(/Szczegóły zakupu/i);
    if (/Zakup anulowany/.test(after.split("\n").slice(0, 4).join("\n"))) continue;
    const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
    const d = lines[1]?.match(/^(\d{1,2}) (\S+) (\d{4})/), mon = MONTH[d?.[2] ?? ""];
    if (!d || !mon) continue;
    const items: Item[] = [];
    lines.forEach((l, j) => {
      const m = l.match(/^(\d+) × ([\d\s]+,\d\d) zł/);
      const name = m && lines.slice(0, j).reverse().find((x) => !/Gwarancja/.test(x));
      if (m && name) items.push({ name, qty: Number(m[1]), unit: zl(m[2]!) });
    });
    const sums = [...body.matchAll(/([\d\s]+,\d\d) zł/g)];
    if (!sums.length) continue;
    orders.push({ date: `${d[3]}-${String(mon).padStart(2, "0")}-${d[1]!.padStart(2, "0")}`, title: lines[0]!, total: zl(sums.at(-1)![1]!), items });
  }
  return orders;
}

const key = (o: Order) => `${o.date}|${o.title}|${o.total}`;
/** The saved orders with the new ones added once; newest first. */
export function mergeOrders(old: Order[], add: Order[]): { orders: Order[]; added: number } {
  // Counted, not a set: the same thing bought twice on one day is two orders; a page pasted again adds none of them.
  const left = new Map<string, number>();
  for (const o of old) left.set(key(o), (left.get(key(o)) ?? 0) + 1);
  const fresh = add.filter((o) => {
    const n = left.get(key(o)) ?? 0;
    return n > 0 ? (left.set(key(o), n - 1), false) : true;
  });
  return { orders: [...old, ...fresh].sort((a, b) => b.date.localeCompare(a.date)), added: fresh.length };
}
