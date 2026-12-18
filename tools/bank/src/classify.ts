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
type Rule = [Group, RegExp, string?];
const RULES: Rule[] = [
  ["cash", /WYPLATA W BANKOMACIE|BANKOMAT|WYPLATA GOTOWKI|Z WYPLATA GOTOWKI/, "cash"],
  ["fees", /OPLATA ZA (M?KONTO|KARTE|PROWADZENIE|PRZELEW)|PROWIZJA|OPLATA MIESIECZNA/],
  ["tax", /\bZUS\b|ZAKLAD UBEZPIECZEN SPOLEC|URZAD SKARBOWY|URZEDU SKARBOWEGO|\/TI\//],
  ["insurance", /GENERALI|UNIQA|\bPZU\b|WARTA|ALLIANZ|HESTIA|LINK4|AVIVA|COMPENSA/, "*"],
  ["insurance", /POLISA|SKLADKA UB|UBEZPIECZ/],
  ["housing", /KREDYT|HIPOTE/, "mortgage"],
  ["housing", /WSPOLNOTA|SPOLDZIELNIA MIESZK|CZYNSZ/, "housing community"],
  ["housing", /OPLATA PRZEKSZTALCENIOWA|PODATEK OD NIERUCHOMOSCI/],
  ["bills", /EON\.PL|\bE\.ON\b|ENERGA|\bPGE\b|TAURON|\bENEA\b|PGNIG|POLSKI GAZ|VEOLIA|MPWIK|FORTUM|STOEN/, "*"],
  ["subscriptions", /GOOGLE ?PLAY|WL\*GOOGLE|GOOGLE ONE/, "Google Play"],
  ["subscriptions", /ANTHROPIC|CLAUDE\.AI/, "Anthropic"],
  ["subscriptions", /OPENAI|CHATGPT/, "OpenAI"],
  ["subscriptions", /APPLE\.COM|ITUNES/, "Apple"],
  ["subscriptions", /SPOTIFY|NETFLIX|YOUTUBE|DISNEY|\bHBO\b|SKYSHOWTIME|CANAL\+|PLAYER\.PL|AMAZON PRIME|AUDIBLE|LEGIMI|STORYTEL|TIDAL|DEEZER|GITHUB|JETBRAINS|MICROSOFT|ADOBE|DROPBOX|NOTION|CANVA|PATREON|FITATU|DUOLINGO|PROTON|1PASSWORD|BITWARDEN|CURSOR|MIDJOURNEY|PERPLEXITY|ICLOUD/, "*"],
  ["phone", /DOLADOWANI[AE]|TOP-?UP/, "prepaid top-ups"],
  ["phone", /ORANGE|T-MOBILE|PLAY\.PL|\bP4\b|PLUSGSM|PLUS\.PL|\bNJU\b|HEYAH|VIRGIN MOBILE|ESIM|AIRALO|\bUPC\b|VECTRA|NETIA|\bINEA\b|STARLINK/, "*"],
  ["accounting", /INFAKT|IFIRMA|WFIRMA|FAKTUROWNIA|BIURO RACHUNKOWE|KSIEGOW/, "*"],
  ["delivery", /JUSH|FRISCO|BARBORA|LISEK|GLOVO|WOLT|UBER ?\*?EATS|PYSZNE|BOLT FOOD|ZAKUPY\.BIEDRONKA|KUCHNIAVIKINGA|BODYCHIEF|MACZFIT/, "*"],
  ["delivery", /CATERING|DIETA|TO DOOR/],
  ["convenience", /ZABKA|FRESHMARKET|CARREFOUR EXPRESS|INMEDIO|RELAY|\bSPAR\b|LEWIATAN/, "*"],
  ["groceries", /BIEDRONKA|LIDL|KAUFLAND|CARREFOUR|AUCHAN|NETTO|\bDINO\b|STOKROTKA|ALDI|POLOMARKET|INTERMARCHE|SPOLEM/, "*"],
  ["groceries", /MARKET|PIEKARNIA|SKLEP|WARZYW/],
  ["eating out", /MCDONALD|\bKFC\b|BURGER KING|STARBUCKS|COSTA COFFEE|PIZZA HUT|SUBWAY/, "*"],
  ["eating out", /RESTAURA|KAWIARNI|CAFE|COFFEE|BISTRO|\bBAR\b|PIZZ|KEBAB|SUSHI|RAMEN|BURGER|LUNCH|GASTRO|\bPUB\b|\bPHO\b|PIEROG|LODY|CUKIERNIA/],
  ["transport", /INTERCITY|\bPKP\b|KOLEJ|\bSKM\b|\bZTM\b|ZARZAD TRANSPORTU|JAKDOJADE|SKYCASH|MOBILET|\bUBER\b|\bBOLT\b|FREE ?NOW|ORLEN|\bBP\b|SHELL|CIRCLE K|\bAMIC\b|PARKING|FLIX|RYANAIR|WIZZ|\bLOT\b|TRAFICAR|PANEK|NEXTBIKE|VETURILO/, "*"],
  ["travel", /AIRBNB|BOOKING|HOTEL|HOSTEL|NOCLEG|APARTAMENT/, "*"],
  ["fun", /STEAM|PLAYSTATION|\bPSN\b|XBOX|NINTENDO|EPIC GAMES|GOG\.COM|MULTIKINO|HELIOS|CINEMA CITY|\bKINO\b|BOWLING|SQUASH|ARCADE|ESCAPE|EBILET|EVENTIM|BILETY|TEATR|MUZEUM|KASA BILETOWA|BILARD|KARAOKE/, "*"],
  ["health", /APTEKA|MEDICOVER|LUX ?MED|ENEL-MED|STOMATOLOG|DENTAL|LEKARZ|KLINIKA|PRZYCHODNIA|SILOWNIA|FITNESS|\bGYM\b|MULTISPORT|CALYPSO|ZDROFIT|OPTYK/],
  ["shopping", /ALLEGRO|AMAZON|MEDIA ?EXPERT|RTV EURO|X-KOM|MORELE|KOMPUTRONIK|IKEA|CASTORAMA|LEROY|UNIQLO|ZALANDO|RESERVED|\bH&M\b|\bZARA\b|DECATHLON|ROSSMANN|HEBE|SEPHORA|DOUGLAS|SHEIN|TEMU|ALIEXPRESS|EMPIK|KAMAMI|BOTLAND|\bOLX\b|VINTED|PEPCO|\bACTION\b|TK ?MAXX|\bCCC\b|DEICHMANN|JYSK/, "*"],
];
const SAVINGS = /TWOJE CELE|NA CEL\b|Z CELU\b|\bS?FIO\b|\bTFI\b|SUBFUNDUSZ|PARASOL|OBLIGACJ|MAKLER|\bXTB\b|\bIKZE\b|\bIKE\b|\bPPK\b|LOKATA/;
const OWN = /PRZELEW W[LŁ]ASNY|REVOLUT|\bWISE\b/;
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

/** One group and payee per line. `owners`: your names (the firm's name too); `dues`: tax and ZUS the provider counted. */
export function classify(ops: BankOp[], owners: string[], dues: Due[]): Line[] {
  const own = owners.map((o) => norm(o).split(/\s+/).filter(Boolean)).filter((w) => w.length);
  return ops.map((op) => {
    const text = norm(`${op.title} ${op.party}`), party = norm(op.party).split(/\s+/);
    const at = (group: Group, p = payee(op)): Line => ({ ...op, group, payee: p });
    if (SAVINGS.test(text)) return at("savings");
    if (OWN.test(text) || own.some((w) => w.every((x) => party.includes(x)))) return at("own", person(op.party) || payee(op));
    if (op.amount < 0 && dues.some((d) => d.amount === -op.amount && days(d.date, op.date) <= 20)) return at("tax");
    if (P2P.test(text)) return at("people", person(op.party) || "BLIK P2P");
    for (const [group, re, name] of RULES) {
      const m = re.exec(text);
      if (m) return at(group, name === "*" ? m[0].replace(/[^A-Z0-9.&+]+/g, " ").trim() : name ?? payee(op));
    }
    const who = person(op.party);
    return who ? at("people", who) : at(op.amount > 0 ? "income" : "other");
  });
}
