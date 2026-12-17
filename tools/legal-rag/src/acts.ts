// The acts the tax agent searches: newest consolidated texts (tekst jednolity) from api.sejm.gov.pl (ELI).
// A consolidated text shows the law on its own date; later changes may exist, so each answer names that date.
import { existsSync } from "node:fs";
import { join } from "node:path";

export const SEJM_HOST = "api.sejm.gov.pl";
export const SOURCES = join(import.meta.dir, "../../../data/sources");

export interface Act {
  file: string; // data/sources/<file>.txt (pdftotext -layout of the official PDF)
  short: string; // the name the agent cites: "PIT", "VAT", "OP" ...
  title: string;
  cite: string; // "Dz.U. 2026 poz. 592"
  eli: string; // "DU/2026/592"
  search?: string; // title words to find a newer consolidated text
}

const du = (y: number, p: number) => ({ file: `DU_${y}_${p}`, cite: `Dz.U. ${y} poz. ${p}`, eli: `DU/${y}/${p}` });

/** Checked 2026-12-08: each is the newest tekst jednolity on api.sejm.gov.pl. */
export const ACTS: Act[] = [
  { ...du(2026, 592), short: "PIT", title: "ustawa o podatku dochodowym od osób fizycznych", search: "podatku dochodowym od osób fizycznych" },
  { ...du(2026, 1263), short: "VAT", title: "ustawa o podatku od towarów i usług", search: "podatku od towarów i usług" },
  { ...du(2026, 622), short: "OP", title: "ustawa – Ordynacja podatkowa", search: "Ordynacja podatkowa" },
  { ...du(2025, 633), short: "KKS", title: "ustawa – Kodeks karny skarbowy", search: "Kodeks karny skarbowy" },
  { ...du(2026, 1474), short: "SUS", title: "ustawa o systemie ubezpieczeń społecznych", search: "systemie ubezpieczeń społecznych" },
  { ...du(2025, 1461), short: "UOZ", title: "ustawa o świadczeniach opieki zdrowotnej finansowanych ze środków publicznych", search: "świadczeniach opieki zdrowotnej finansowanych" },
  { ...du(2026, 30), short: "CEIDG", title: "ustawa o Centralnej Ewidencji i Informacji o Działalności Gospodarczej i Punkcie Informacji dla Przedsiębiorcy", search: "Centralnej Ewidencji i Informacji o Działalności Gospodarczej" },
  { ...du(2025, 237), short: "NIP", title: "ustawa o zasadach ewidencji i identyfikacji podatników i płatników", search: "zasadach ewidencji i identyfikacji podatników" },
  { ...du(2026, 1484), short: "PP", title: "ustawa – Prawo przedsiębiorców", search: "Prawo przedsiębiorców" },
  { ...du(2025, 843), short: "RYCZ", title: "ustawa o zryczałtowanym podatku dochodowym od niektórych przychodów osiąganych przez osoby fizyczne", search: "zryczałtowanym podatku dochodowym od niektórych przychodów" },
  { ...du(2026, 1228), short: "RMF-odsetki", title: "rozporządzenie MF w sprawie naliczania odsetek za zwłokę" },
  { file: "MP_2026_269", short: "MP-odsetki", title: "obwieszczenie MF w sprawie stawki odsetek za zwłokę", cite: "M.P. 2026 poz. 269", eli: "MP/2026/269" },
  { file: "dzu-2025-1305", short: "RMF-mikrorachunek", title: "rozporządzenie MF w sprawie wpłat na mikrorachunek podatkowy", cite: "Dz.U. 2025 poz. 1305", eli: "DU/2025/1305" },
  { file: "dzu-2026-1510", short: "RMF-mikrorachunek-2027", title: "rozporządzenie MF w sprawie wpłat na mikrorachunek podatkowy (od 2027)", cite: "Dz.U. 2026 poz. 1510", eli: "DU/2026/1510" },
  { file: "dzu-2026-537", short: "RMF-przelew", title: "rozporządzenie MF w sprawie wzoru polecenia przelewu na rachunek organu podatkowego", cite: "Dz.U. 2026 poz. 537", eli: "DU/2026/537" },
];

export const actUrl = (a: Act) => `https://${SEJM_HOST}/eli/acts/${a.eli}/text.pdf`;
export const actPath = (a: Act, dir = SOURCES) => join(dir, `${a.file}.txt`);
export const presentActs = (dir = SOURCES) => ACTS.filter((a) => existsSync(actPath(a, dir)));

type Fetch = (url: string) => Promise<{ status: number; json(): Promise<unknown> }>;

/** The newest consolidated text of an act on api.sejm.gov.pl, or undefined if none found. GET only. */
export async function newestConsolidated(a: Act, f: Fetch = fetch): Promise<{ eli: string; date: string } | undefined> {
  if (!a.search) return undefined;
  const url = `https://${SEJM_HOST}/eli/acts/search?title=${encodeURIComponent(a.search)}&type=Obwieszczenie&limit=50`;
  if (new URL(url).host !== SEJM_HOST) throw new Error("host lock");
  const r = await f(url);
  if (r.status !== 200) throw new Error(`sejm API: HTTP ${r.status}`);
  const items = ((await r.json()) as { items?: { ELI: string; title: string; promulgation?: string }[] }).items ?? [];
  const hit = items.filter((i) => i.title.includes("jednolitego tekstu ustawy") && i.title.includes(a.search!))
    .sort((x, y) => (y.promulgation ?? "").localeCompare(x.promulgation ?? ""))[0];
  return hit && { eli: hit.ELI, date: hit.promulgation ?? "" };
}
