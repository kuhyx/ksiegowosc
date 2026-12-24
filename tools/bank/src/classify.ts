// Each bank line gets a group and a payee, for `spend` (docs/spending.md). Pure.
import type { Grosze } from "@ksiegowosc/domain";
import type { BankOp } from "./mbank";

/** The groups; the last four move money, but spend none. */
export const GROUPS = ["housing", "bills", "phone", "insurance", "subscriptions", "accounting", "groceries", "convenience",
  "delivery", "eating out", "transport", "travel", "shopping", "fun", "health", "cash", "fees", "people", "other",
  "savings", "own", "tax", "income"] as const;
export type Group = (typeof GROUPS)[number];

export const norm = (s: string) => s.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/Ł/g, "L");

// [group, words, payee]: payee "*" names the payee by the words it matched; none takes the name from the line.
export type Rule = [Group, RegExp, string?];
const RULES: Rule[] = [
  ["cash", /WYPLATA W BANKOMACIE|BANKOMAT|WYPLATA GOTOWKI|Z WYPLATA GOTOWKI/, "cash"],
  ["fees", /OPLATA ZA (M?KONTO|KARTE|PROWADZENIE|PRZELEW)|PROWIZJA|OPLATA MIESIECZNA/],
  ["tax", /\bZUS\b|ZAKLAD UBEZPIECZEN SPOLEC|URZAD SKARBOWY|URZEDU SKARBOWEGO|\/TI\//],
  ["insurance", /POLISA|SKLADKA UB|UBEZPIECZ|INSURANCE/],
  ["housing", /KREDYT|HIPOTE/, "mortgage"],
  ["housing", /WSPOLNOTA|SPOLDZIELNIA MIESZK|CZYNSZ/, "housing community"],
  ["housing", /PODATEK OD NIERUCHOMOSCI/],
  ["bills", /ENERGIA|ENERGETYK|\bGAZ\b|GAZOWNI|WODOCIAG|CIEPLOWNI|ZA PRAD|SMIECI|ODPADY/],
  ["subscriptions", /SUBSKRYPCJA|SUBSCRIPTION|PREMIUM/],
  ["phone", /DOLADOWANI[AE]|TOP-?UP/, "prepaid top-ups"],
  ["phone", /TELEKOM|TELECOM|\bMOBILE\b|\bESIM\b/],
  ["accounting", /BIURO RACHUNKOWE|KSIEGOW/],
  ["delivery", /CATERING|DIETA/],
  ["convenience", /KIOSK|SKLEP NOCNY|SKLEP 24/, "*"],
  ["groceries", /MARKET|PIEKARNIA|SKLEP|WARZYW|SPOZYW|DELIKATESY/],
  ["eating out", /RESTAURA|KAWIARNI|CAFE|COFFEE|BISTRO|\bBAR\b|PIZZ|KEBAB|SUSHI|RAMEN|BURGER|LUNCH|GASTRO|\bPUB\b|PIEROG|LODY|CUKIERNIA/],
  ["transport", /KOLEJ|KOMUNIKAC|ZARZAD TRANSPORTU|PARKING|PALIW|AUTOSTRADA|\bTAXI\b/],
  ["travel", /HOTEL|HOSTEL|NOCLEG|APARTAMENT|AIRLINES/],
  ["fun", /\bKINO\b|CINEMA|TEATR|MUZEUM|KONCERT|BILETY|KASA BILETOWA|\bGAMES\b/],
  ["health", /APTEKA|STOMATOLOG|DENTAL|LEKARZ|KLINIKA|PRZYCHODNIA|SILOWNIA|FITNESS|\bGYM\b|OPTYK/],
  ["shopping", /ALLEGRO/, "*"],
  ["shopping", /DROGERIA|KSIEGARNIA|MEBLE|ODZIEZ|OBUWIE|ELEKTRONIK/],
];
const SAVINGS = /TWOJE CELE|NA CEL\b|Z CELU\b|\bS?FIO\b|\bTFI\b|SUBFUNDUSZ|PARASOL|OBLIGACJ|MAKLER|\bIKZE\b|\bIKE\b|\bPPK\b|LOKATA/;
const OWN = /PRZELEW W[LŁ]ASNY|REVOLUT/;
const P2P = /P2P|PRZELEW NA TELEFON|BLIK NA TELEFON/;
const FIRM = /\b(SP|SPOLKA|SA|S\.A\.|INC|LTD|GMBH|LLC|URZAD|FUNDACJA|BANK|FUND|GMINA|MIASTO|SERVICES|STUDIO|SKLEP|SHOP)\b/;
// What the bank adds after the payee in a title: the kind of the line.
const CUT = /\s+(ZAKUP PRZY UZYCIU KARTY|BLIK ZAKUP E-COMMERCE|TRANSAKCJA BLIK|ZAKUP KARTA|TRANSAKCJA KARTA|BLIK P2P|PRZELEW Z RACHUNKU|PRZELEW ZEWNETRZNY|POS ZWROT TOWARU)\b.*$/;

/** A person's name with the street cut off ("JAN KOWALSKI UL. LIPOWA 1" -> "JAN KOWALSKI"), or "" when it names no person. */
export function person(party: string): string {
  const n = norm(party).replace(/\s+(UL|AL|OS)\.?\s.*$/, "").replace(/\s+\S*\d.*$/, "").trim();
  return /^[A-Z-]+( [A-Z-]+){1,2}$/.test(n) && !FIRM.test(n) ? n : "";
}

/** The payee from the line: the merchant before the bank's words, else the other side, else the title. */
export function payee(op: BankOp): string {
  const t = norm(op.title);
  const n = (CUT.test(t) ? t.replace(CUT, "") : norm(op.party) || t)
    .replace(/^(WWW\.|WL\*|PAYU\*|PAYPAL \*)/, "").replace(/\*.*$/, "").replace(/\s+(ZA?|K)\.?\d+\b.*$/, "")
    .replace(/\s+\d[\d\s/.-]*$/, "").replace(/\s+SKLADKA.*$|,.*$/, "").replace(/\s+(SP\.? ?Z ?O\.? ?O\.?|S\.A\.|SPOLKA.*)$/, "").trim();
  return n.slice(0, 32) || "?";
}

export interface Due { date: string; amount: Grosze }
export interface Line extends BankOp { group: Group; payee: string }
export const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** One group and payee per line. `owners`: your names (the firm's name too); `dues`: tax and ZUS the provider counted;
 *  `mine`: your own rules (merchants.json), looked at before the list above. */
export function classify(ops: BankOp[], owners: string[], dues: Due[], mine: Rule[] = []): Line[] {
  const own = owners.map((o) => norm(o).split(/\s+/).filter(Boolean)).filter((w) => w.length);
  return ops.map((op) => {
    const text = norm(`${op.title} ${op.party}`), party = norm(op.party).split(/\s+/);
    const at = (group: Group, p = payee(op)): Line => ({ ...op, group, payee: p });
    if (SAVINGS.test(text)) return at("savings");
    if (OWN.test(text) || own.some((w) => w.every((x) => party.includes(x)))) return at("own", person(op.party) || payee(op));
    if (op.amount < 0 && dues.some((d) => d.amount === -op.amount && days(d.date, op.date) <= 20)) return at("tax");
    if (P2P.test(text)) return at("people", person(op.party) || "BLIK P2P");
    for (const [group, re, name] of [...mine, ...RULES]) {
      const m = re.exec(text);
      if (m) return at(group, name === "*" ? m[0].replace(/[^A-Z0-9.&+]+/g, " ").trim() : name ?? payee(op));
    }
    const who = person(op.party);
    return who ? at("people", who) : at(op.amount > 0 ? "income" : "other");
  });
}
