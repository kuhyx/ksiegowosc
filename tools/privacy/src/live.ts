// The real values of this PC's owner, read at run time from the private folders. They are never written anywhere:
// a new bank line, invoice or letter is covered by itself (docs/privacy.md).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { amounts, isDummy, isNobodysMail, mails, numbers, plain, stamps, tokens, words } from "./text";

export interface Live {
  /** The kinds a value is looked up by: number, amount (grosze), email, id, time. */
  sets: Record<"number" | "amount" | "email" | "id" | "time", Set<string>>;
  /** Names and titles as plain words, by their first word. */
  phrases: Map<string, string[][]>;
  /** Lines of private-values.txt, plain, looked for anywhere. */
  parts: string[];
}
/** ~/.config/ksiegowosc/privacy.json: more folders to read (under home), live values that are public anyway (laws, shops),
 *  commits that must never be pushed. */
export interface Extra { roots?: string[]; public?: string[]; never?: string[] }

const ROOTS = [".config/ksiegowosc", ".local/share/ksiegowosc"];
/** Not the owner's: the browser's own files, what the test tools made, the law library, the offices' blank forms and guides. */
const SKIP = /chrome-profile|\/(?:test-month|jpk-test|ksef-test|invoice-test)\/|legal\.db|\/guides\/|\/druki\/|node_modules|privacy\.json$|\.xsd$/;
/** Keys and XML tags whose text names somebody or something of the owner. */
const NAMES = /party|client|buyer|seller|merchant|receiver|company_name|first_name|last_name|full_name|owner_|surname|street|city|address|title|project|appid|^(name|who|rclone)$|nazwa|nazwisko|imie|ulica|miejscowosc|adresl|^p_7$/i;
const NOT_NAMES = /kind|country|period|signature|tax_code|number|_id$|post_code|uuid|global/i;
/** A person: each word counts alone. */
const PERSON = /first_name|last_name|full_name|owner_|surname|nazwisko|imie/i;
const TITLES = /title|p_7|^name$/i;
const FORMS = /\b(?:sp(?:olka)? z o ?o|s a|sa|inc|ltd|llc|gmbh|limited|ul|al)\b/g;
/** Words of offices, banks and this app's own titles: a name made only of them ("ZUS za listopad 2026") is anybody's. */
const OFFICE = new Set(("urzad urzedu skarbowy skarbowego naczelnik naczelnika zaklad zakladu ubezpieczen spolecznych zus za do na z i w nr " +
  "pit vat jpk ksef dra upo ceidg nfz firma firmy konto firmowe prywatne oplata przelew przychodzacy wychodzacy blik telefon p2p transakcja karta " +
  "wplata zwrot podatek podatku skladki faktura faktury invoice spis natury podpisany remanent podglad ksiegowosc zrobienia korekta umowa nota " +
  "unknown description zaloguj sie styczen luty marzec kwiecien maj czerwiec lipiec sierpien wrzesien pazdziernik listopad grudzien").split(" "));
const DAYS = /^(firmStart|start|signed|from)$/;
const MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "wrzesnia", "pazdziernika", "listopada", "grudnia"];

export const emptyLive = (): Live =>
  ({ sets: { number: new Set(), amount: new Set(), email: new Set(), id: new Set(), time: new Set() }, phrases: new Map(), parts: [] });

export function addPhrase(live: Live, text: string, key: string): void {
  const list = words(plain(text).replace(/[^a-z0-9]+/g, " ").replace(FORMS, " ")).map((w) => w.value);
  const letters = list.filter((w) => /[a-z]{3}/.test(w));
  const put = (p: string[]) => {
    const first = p[0] as string;
    const old = live.phrases.get(first) ?? [];
    if (!old.some((o) => o.join(" ") === p.join(" "))) live.phrases.set(first, [...old, p]);
  };
  if (list.every((w) => OFFICE.has(w) || MONTHS.includes(w) || /^\d+$/.test(w))) return;
  if (PERSON.test(key)) for (const w of letters) if (w.length >= 4 && !OFFICE.has(w)) put([w]);
  if (letters.length === 0 || list.join("").length < 5) return;
  if (list.length === 1 && TITLES.test(key)) return; // "Przelew": a title of one word tells nothing
  put(list);
}

/** Numbers, amounts from 100 zł, addresses, ids and moments of any text. */
export function addText(live: Live, text: string): void {
  for (const { value } of numbers(text)) if (!isDummy(value)) live.sets.number.add(value);
  for (const { value } of amounts(text)) addAmount(live, value);
  for (const { value } of mails(text)) if (!isNobodysMail(value)) live.sets.email.add(value);
  for (const { value } of tokens(text)) live.sets.id.add(value);
  for (const { value } of stamps(text)) live.sets.time.add(value);
}

/** From 100 zł and with grosze: a round or a small sum is anybody's. */
export function addAmount(live: Live, grosze: string): void {
  if (/^\d{5,9}$/.test(grosze) && !grosze.endsWith("00")) live.sets.amount.add(grosze);
}

/** A day of the firm's own story (its start, its contract) in the ways a text writes it. The first of a month is any test's day. */
export function addDay(live: Live, day: string): void {
  const [y, m, d] = day.split("-") as [string, string, string];
  if (d === "01") return;
  live.parts.push(...new Set([day, `${d}.${m}.${y}`, `${Number(d)}.${m}.${y}`, `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`]));
}

/** own = one of the owner's settings, where a day tells his story. */
function walk(live: Live, value: unknown, key: string, own: boolean): void {
  if (Array.isArray(value)) for (const v of value) walk(live, v, key, own);
  else if (typeof value === "object" && value) {
    for (const [k, v] of Object.entries(value)) {
      if (/[a-z]/i.test(k) && k.includes(":")) addPhrase(live, k.slice(k.indexOf(":") + 1), "title");
      else addText(live, k);
      walk(live, v, /^\d+$/.test(k) ? key : k, own);
    }
  } else if (typeof value === "number") {
    addAmount(live, String(Number.isInteger(value) ? Math.abs(value) : Math.round(Math.abs(value) * 100)));
    if (value > 1e7 && Number.isInteger(value) && !isDummy(String(value))) live.sets.number.add(String(value));
  } else if (typeof value === "string") {
    if (own && DAYS.test(key) && /^\d{4}-\d\d-\d\d$/.test(value)) addDay(live, value);
    addText(live, value);
    if (NAMES.test(key) && !NOT_NAMES.test(key)) addPhrase(live, value, key);
  }
}

export function addFile(live: Live, path: string, text: string): void {
  const ext = extname(path);
  // The shops the owner added himself: [group, words of the line, name], as tools/bank reads them.
  if (path.endsWith("/merchants.json")) for (const [, shops] of JSON.parse(text) as string[][]) for (const s of (shops ?? "").replace(/\\\w/g, " ").split("|")) addPhrase(live, s, "merchant");
  if (ext === ".json") {
    try {
      const json = JSON.parse(text);
      // The provider's names of its fields, values and files are private; the names this repo gives them are not.
      if (path.endsWith("/provider.json")) {
        for (const k of ["fields", "values"]) json[k] = Object.keys(json[k] ?? {});
        json.oldFiles = Object.values(json.oldFiles ?? {});
      }
      return walk(live, json, "", path.includes("/.config/"));
    } catch { /* half a file: read it as text */ }
  }
  if (ext === ".xml") {
    for (const m of text.matchAll(/<(?:\w+:)?(\w+)[^<>]*>([^<>]+)</g)) walk(live, m[2], m[1] as string, false);
    return;
  }
  if (path.endsWith("private-values.txt")) live.parts.push(...text.split("\n").map((l) => plain(l.trim())).filter((l) => l.length > 3));
  addText(live, text);
}

export type PdfText = (path: string) => Promise<string>;
export const pdftotext: PdfText = async (path) => {
  const p = Bun.spawn(["pdftotext", "-layout", path, "-"], { stdout: "pipe", stderr: "ignore" });
  return new Response(p.stdout).text();
};

/** Every value of the private folders; undefined when this PC has none (then nobody can say a text is clean). */
export async function readLive(home: string, pdf: PdfText = pdftotext): Promise<Live | undefined> {
  if (!existsSync(join(home, ROOTS[0] as string))) return undefined;
  const conf = join(home, ROOTS[0] as string, "privacy.json");
  const extra = (existsSync(conf) ? JSON.parse(readFileSync(conf, "utf8")) : {}) as Extra;
  const live = emptyLive();
  const pdfs: string[] = [];
  for (const root of [...ROOTS, ...(extra.roots ?? [])].map((r) => join(home, r)).filter((r) => existsSync(r))) {
    const all = readdirSync(root, { recursive: true, withFileTypes: true }).map((entry) => ({ entry, path: join(entry.parentPath, entry.name) }));
    for (const { entry, path } of all.sort((a, b) => (a.path < b.path ? -1 : 1))) { // the same order on each disk
      if (!entry.isFile() || SKIP.test(path)) continue;
      // The name of a document the owner put there ("umowa-najmu-X.pdf"); other names are the code's own.
      if (path.includes("/documents/")) addPhrase(live, entry.name.replace(/\.\w+$/, ""), "title");
      if (/\.(json|xml|csv|jsonl|txt|html|xhtml|eml)$/.test(path) || !extname(path)) addFile(live, path, readFileSync(path, "utf8"));
      else if (path.endsWith(".pdf")) pdfs.push(path);
    }
  }
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let path = pdfs.pop(); path; path = pdfs.pop()) addText(live, await pdf(path));
  }));
  forget(live, extra.public ?? []);
  return live;
}

/** Takes out what is public anyway: the law's amounts, a shop's name. */
export function forget(live: Live, values: string[]): void {
  for (const v of values) {
    for (const set of Object.values(live.sets)) set.delete(v.toLowerCase());
    const phrase = words(v).map((w) => w.value).join(" ");
    const first = phrase.split(" ")[0] as string;
    live.phrases.set(first, (live.phrases.get(first) ?? []).filter((p) => p.join(" ") !== phrase));
  }
}
