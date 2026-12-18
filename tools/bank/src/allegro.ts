// Allegro purchases (docs/spending.md): Allegro has no API for what you bought and its mails go elsewhere, so you copy
// the page allegro.pl/moje-allegro/zakupy/kupione (Ctrl+A, Ctrl+C after "Pokaż więcej" to the end) and paste it.
// parseAllegro reads the orders from that text; mergeOrders adds the new ones; groups and repeats say where it goes.

export interface Item { name: string; qty: number; unit: number }
export interface Order { date: string; title: string; total: number; items: Item[] }

const MONTH: Record<string, number> = { sty: 1, lut: 2, mar: 3, kwi: 4, maj: 5, cze: 6, lip: 7, sie: 8, wrz: 9, "paź": 10, lis: 11, gru: 12 };
const zl = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

/** The orders in the copied page, newest first as Allegro shows them; a cancelled one ("Zakup anulowany") is left out. */
export function parseAllegro(text: string): Order[] {
  const parts = text.split("Zaznacz zakup: ").slice(1);
  const orders: Order[] = [];
  for (const p of parts) {
    const [body = "", after = ""] = p.split("Szczegóły zakupu");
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

/** Groups by the words in an item's name; the first that fits wins, the last takes the rest. */
export const GROUPS: [string, RegExp][] = [
  ["Klawiatury", /klawiatur/], ["Myszki", /mysz|accura/],
  ["Komputer, monitor, części", /monitor|laptop|procesor|płyta główna|pamięć ram|karta diagnost|tester zasil|ssd|przycisk włącz|raspberry|zasilacz|karta sieciowa/],
  ["Telefon i etui", /smartfon|telefon|etui|szkło hart|nokia|ładowarka|przejściówka|adapter usb|tomtoc/],
  ["Słuchawki, gry, gadżety", /słuchawki(?! nauszniki)|głośnik|genesis|dyktafon|ps2|dualshock|8bitdo|bluetooth|usb-bt|tapo|nfc/],
  ["Papier i toner", /papier (biurowy|ksero|do drukarki)|toner/],
  ["Spodnie, jeansy", /jeans|wrangler|lee |spodnie|chino/], ["Buty", /buty|trampki|klapki/],
  ["Ubrania inne", /koszul|bokserk|skarpet|kurtk|czapk|rękawice taktyczne|rękawiczki (męskie|zimowe)|dres|pasek|spodenki|szorty|kamizelk/],
  ["Siłownia, suplementy", /hantle|obciąż|ławka|odżywka|omega|vitamin|olej rybny|ręcznik trening|żel energ/],
  ["Góry, bieganie, biwak", /namiot|plecak|mata|poduszka volven|katadyn|saperk|(?<!pod )prysznic|czajnik|softflask|butelka|zatyczki|heatbank|survival/],
  ["Rakiety, gry z piłką", /rakiet|tenis|piłecz|siatka|tablica wyników|bramkarsk/],
  ["Udrażniacze", /kret|udrażn|udrożn|spiral|starwax/],
  ["Hydraulika: części, narzędzia", /syfon|korek z przel|uszczelk|pasta poślizg|bateria kuchenna|szczypce.*rur|piła|rękawice robocze|gogle|nauszniki/],
  ["AGD", /odkurz|robot sprz|płyta indukc|wentylator|opiekacz|filtry szczot|budzik|gaśnic|żarówk/],
  ["Dom: narzędzia, naprawy", /organizer|wykrętak|łom|poduszka montaż|śrubokręt|wkrętaki|przedłużka|taśma|mikrofibr|moskitier|sejf|pasta polersk|wosk|klej|worek próżn|parasol|osy|owad/],
  ["Książki, zeszyty", /clean code|atomic|syndrom|spadochron|zastanym kodem|atlas|brulion|fiszki|papeteria|kości do gry/],
  ["Chemia: sprzątanie, pranie, worki, papier toaletowy", /papier toalet|worki|prania|woolite|fairy|zmywak|rękawiczki nitryl/],
  ["Higiena i kosmetyki", /ziaja|żel pod prysz|szampon|mydło|rexona|colgate|oral-b|pasta do zęb|gillette|lanolina|patyczki|reuzel|pomada|syoss|bama|peggy|bebird|upright/],
  ["Zdrowie: nos", /hysan|hydromarin|puri|sinus/], ["Jedzenie, kawa, napoje, gumy", /orbit|kawa|bolero|woda mineraln|chleb|sztućc/],
  ["Okulary: ściereczki, płyn", /okular/], ["Baterie", /bateri/], ["Inne", /./],
];
export const groupOf = (name: string) => GROUPS.find(([, r]) => r.test(name.toLowerCase()))![0];

export interface GroupSum { group: string; total: number; last12: number; n: number }
/** Each group's sum, all time and in the 12 months to `today`, biggest first. */
export function groups(orders: Order[], today: string): GroupSum[] {
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`, m = new Map<string, GroupSum>();
  for (const o of orders) for (const i of o.items) {
    const g = groupOf(i.name), s = m.get(g) ?? { group: g, total: 0, last12: 0, n: 0 }, v = i.qty * i.unit;
    s.total += v, s.n += i.qty, o.date > from && (s.last12 += v), m.set(g, s);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

export interface Repeat { name: string; times: number; qty: number; total: number; min: number; avg: number; max: number; last: string }

const STOP = new Set(["do", "na", "dla", "ze", "the", "and", "usb", "szt", "czarna", "czarny", "czarne", "biała", "biały", "białe", "męskie", "męska", "męski", "nowa", "nowy", "mocny", "mocne", "duży", "duża", "mała", "mały", "zestaw", "komplet"]);
const UNIT = /^\d+(ml|g|l|szt|cm|mm|m|kg|gb|tb|w|mah|v|x\d+)$|^[wl]\d\d$|^\d+w\d+$/;
const words = (name: string) => new Set(name.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length >= 3 && !STOP.has(w)));
/** A model mark: letters and digits together (K120, Z3700, M90), not a size or unit (560g, W33, 3w1). */
const models = (ws: Set<string>) => [...ws].filter((w) => /\d/.test(w) && /\p{L}/u.test(w) && !UNIT.test(w));
/** One product under other listings' names: the same model mark, or 3 words shared and 40% of the shorter name's. */
export function sameThing(a: string, b: string): boolean {
  const A = words(a), B = words(b), mb = new Set(models(B));
  if (models(A).some((m) => mb.has(m))) return true;
  const shared = [...A].filter((w) => B.has(w)).length;
  return shared >= 3 && shared >= 0.4 * Math.min(A.size, B.size);
}

/** The things bought on more than one day (sameThing joins the listings): pieces, unit price low/avg/high, last day. */
export function repeats(orders: Order[]): Repeat[] {
  const buys = orders.flatMap((o) => o.items.map((i) => ({ name: i.name, date: o.date, qty: i.qty, unit: i.unit })));
  const root = buys.map((_, i) => i), find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  for (let i = 0; i < buys.length; i++) for (let j = 0; j < i; j++) if (find(i) !== find(j) && sameThing(buys[i]!.name, buys[j]!.name)) root[find(i)] = find(j);
  const m = new Map<number, typeof buys>();
  buys.forEach((b, i) => m.set(find(i), [...(m.get(find(i)) ?? []), b]));
  return [...m.values()].filter((bs) => new Set(bs.map((b) => b.date)).size > 1).map((bs) => {
    const qty = bs.reduce((s, b) => s + b.qty, 0), total = bs.reduce((s, b) => s + b.qty * b.unit, 0), u = bs.map((b) => b.unit);
    const name = bs.map((b) => b.name).sort((x, y) => x.length - y.length)[0]!;
    return { name, times: bs.length, qty, total, min: Math.min(...u), avg: total / qty, max: Math.max(...u), last: bs.map((b) => b.date).sort().at(-1)! };
  }).sort((a, b) => b.total - a.total);
}

export interface Tip { text: string; year?: number }
export interface AllegroSummary {
  orders: number; total: number; from: string; to: string; last12: number;
  years: { year: string; total: number; n: number }[];
  /** The 24 months to `today`, each with its sum (0 for none). */
  months: { month: string; total: number }[];
  groups: GroupSum[]; repeats: Repeat[];
  biggest: { date: string; title: string; total: number }[];
  tips: Tip[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const zl0 = (x: number) => String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const pln = (x: number) => x.toFixed(2).replace(".", ",");

/** What the orders say, for the app: sums by year and month, the groups, what repeats, the biggest, and where it could cost less. */
export function allegroSummary(orders: Order[], today: string): AllegroSummary {
  const sorted = [...orders].sort((a, b) => a.date.localeCompare(b.date));
  const from = sorted[0]?.date ?? "", to = sorted.at(-1)?.date ?? "";
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const years = new Map<string, { year: string; total: number; n: number }>();
  for (const o of sorted) {
    const y = years.get(o.date.slice(0, 4)) ?? { year: o.date.slice(0, 4), total: 0, n: 0 };
    y.total += o.total, y.n++, years.set(y.year, y);
  }
  const months = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 24 + i, 1)).toISOString().slice(0, 7);
    return { month: d, total: r2(sorted.filter((o) => o.date.startsWith(d)).reduce((s, o) => s + o.total, 0)) };
  });
  const reps = repeats(orders);
  // Bought at a spread of prices: what it would have cost at your own lowest, a year (over the span of the orders).
  const span = from ? Math.max(1, (Date.parse(to) - Date.parse(from)) / 86_400_000 / 365) : 1;
  const tips: Tip[] = [];
  // Over 1.8 times the price is most likely another pack size, not the same thing dearer; under 20 zł is not worth a word.
  const spread = reps.filter((r) => r.qty >= 3 && r.max > r.min * 1.15 && r.max < r.min * 1.8 && r.total - r.min * r.qty >= 20);
  for (const r of spread) {
    const over = r.total - r.min * r.qty;
    tips.push({ text: `${r.name}: ${r.qty} szt. po ${pln(r.min)}–${pln(r.max)} zł. Po twojej najniższej cenie wyszłoby ${zl0(over)} zł taniej: kup kilka naraz, gdy cena spadnie.`, year: Math.round(over / span) });
  }
  const steady = reps.filter((r) => r.qty >= 3 && r.max <= r.min * 1.15);
  if (steady.length) tips.push({ text: `${steady.length} rzeczy kupujesz regularnie blisko swojej najniższej ceny (np. ${steady.slice(0, 3).map((r) => r.name.split(/\s+/).slice(0, 2).join(" ")).join(", ")}): tu niewiele da się urwać.` });
  tips.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));
  return {
    orders: orders.length, total: r2(orders.reduce((s, o) => s + o.total, 0)), from, to,
    last12: r2(orders.filter((o) => o.date > yearAgo).reduce((s, o) => s + o.total, 0)),
    years: [...years.values()].map((y) => ({ ...y, total: r2(y.total) })), months,
    groups: groups(orders, today).map((g) => ({ ...g, total: r2(g.total), last12: r2(g.last12) })),
    repeats: reps.slice(0, 25).map((r) => ({ ...r, total: r2(r.total), avg: r2(r.avg) })),
    biggest: [...orders].sort((a, b) => b.total - a.total).slice(0, 10).map(({ date, title, total }) => ({ date, title, total })),
    tips,
  };
}
