// Fetches an official schema set (FA(3) for KSeF, JPK_V7M(3) for VAT, JPK_PKPIR(3) / JPK_EWP(4), ZUS KEDU) into a local cache, checks
// each file's SHA-256 against packages/xml/schema/<set>/SHA256SUMS, and points each schemaLocation
// at the local copy. The XSD files are too big to keep in git (repo cap: 15 KB per file).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ED = "http://crd.gov.pl/xml/schematy/dziedzinowe/mf/";
const PD_TYPES = {
  "StrukturyDanych_v10-0E.xsd": ED + "2022/01/05/eD/DefinicjeTypy/StrukturyDanych_v10-0E.xsd",
  "ElementarneTypyDanych_v10-0E.xsd": ED + "2022/01/05/eD/DefinicjeTypy/ElementarneTypyDanych_v10-0E.xsd",
  "KodyKrajow_v10-0E.xsd": ED + "2022/01/05/eD/DefinicjeTypy/KodyKrajow_v10-0E.xsd",
  "KodyUrzedowSkarbowych_v8-0E.xsd": ED + "2022/01/05/eD/KodyUrzedowSkarbowych/KodyUrzedowSkarbowych_v8-0E.xsd",
} as const;
const SETS = {
  fa3: {
    "schemat.xsd": "https://crd.gov.pl/wzor/2025/06/25/13775/schemat.xsd",
    "StrukturyDanych_v10-0E.xsd": ED + "2022/01/05/eD/DefinicjeTypy/StrukturyDanych_v10-0E.xsd",
    "ElementarneTypyDanych_v10-0E.xsd": ED + "2022/01/05/eD/DefinicjeTypy/ElementarneTypyDanych_v10-0E.xsd",
    "KodyKrajow_v10-0E.xsd": ED + "2022/01/05/eD/DefinicjeTypy/KodyKrajow_v10-0E.xsd",
  },
  jpk_v7m3: {
    "schemat.xsd": "https://crd.gov.pl/wzor/2025/12/19/14090/schemat.xsd",
    "StrukturyDanych_v12-0E.xsd": ED + "2022/09/13/eD/DefinicjeTypy/StrukturyDanych_v12-0E.xsd",
    "KodyKrajow_v13-0E.xsd": ED + "2023/09/06/eD/KodyKrajow/KodyKrajow_v13-0E.xsd",
    "KodyUrzedowSkarbowych_v8-0E.xsd": ED + "2022/01/05/eD/KodyUrzedowSkarbowych/KodyUrzedowSkarbowych_v8-0E.xsd",
  },
  // The yearly income-tax JPKs (from the 2026 books), from the MF page "Struktury JPK w podatkach dochodowych".
  jpk_pkpir3: {
    "schemat.xsd": "https://www.gov.pl/attachment/70b78fa0-9183-400d-a967-eeacdcb87e57",
    ...PD_TYPES,
  },
  jpk_ewp4: {
    "schemat.xsd": "https://www.gov.pl/attachment/67b55c59-e05c-42f0-be4c-28afcca460b6",
    ...PD_TYPES,
  },
  // ZUS KEDU 5.7 (EWD spec 2.27, valid from 2026-04-25), from the ZUS BIP page "Dokumenty ubezpieczeniowe".
  kedu57: {
    "schemat.xsd": "https://bip.zus.pl/documents/493361/13983870/Wersja+elektroniczna+schematu+KEDU+dla+specyfikacji+w+wersji+2.27+Plik+do+pobrania+w+wersji+XSD+%5B92+KB%5D+-+wa%C5%BCny+od+25.04..2026+r..xsd/197b27e0-9975-11a4-f0dc-0eca51672eb2",
    "xmldsig-core-schema.xsd": "https://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd",
  },
} as const;
export type SchemaSet = keyof typeof SETS;

export function expectedSums(set: SchemaSet = "fa3"): Record<string, string> {
  const text = readFileSync(join(import.meta.dir, `../schema/${set}/SHA256SUMS`), "utf8");
  return Object.fromEntries(text.trim().split("\n").map((l) => l.split(/\s+/).reverse() as [string, string]));
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const localize = (xsd: string) =>
  xsd.replace(/schemaLocation="https?:\/\/(?:crd\.gov\.pl|www\.w3\.org)\/[^"]*\/([^/"]+\.xsd)"/g, 'schemaLocation="$1"');

/** What ensureXsd reads from outside; tests pass a fake fetch and their own sums. */
export interface XsdIo { fetch?: (url: string, init?: RequestInit) => Promise<Response>; sums?: Record<string, string> }

/** Returns the path of the local main schema. Downloads only the files not yet cached. */
export async function ensureXsd(set: SchemaSet, dir = join(homedir(), ".cache/ksiegowosc/xsd", set), io: XsdIo = {}): Promise<string> {
  const sources: Record<string, string> = SETS[set];
  const get = io.fetch ?? fetch;
  mkdirSync(join(dir, "original"), { recursive: true });
  for (const [name, want] of Object.entries(io.sums ?? expectedSums(set))) {
    const orig = join(dir, "original", name);
    let bytes = existsSync(orig) ? readFileSync(orig) : undefined;
    if (!bytes || sha256(bytes) !== want) {
      const url = sources[name]?.replace(/^http:/, "https:");
      if (!url) throw new Error(`no source for ${name}`);
      // The state's servers never answer some networks (GitHub's machines): say so, do not wait for ever.
      const res = await get(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      bytes = Buffer.from(await res.arrayBuffer());
      const got = sha256(bytes);
      if (got !== want) throw new Error(`${name}: SHA-256 ${got}, expected ${want}. Did the MF change the schema?`);
      writeFileSync(orig, bytes);
    }
    writeFileSync(join(dir, name), localize(bytes.toString("utf8")));
  }
  return join(dir, "schemat.xsd");
}

export const ensureFa3Xsd = (dir?: string) => ensureXsd("fa3", dir);
export const ensureJpkXsd = (dir?: string) => ensureXsd("jpk_v7m3", dir);
export const ensurePkpirXsd = (dir?: string) => ensureXsd("jpk_pkpir3", dir);
export const ensureEwpXsd = (dir?: string) => ensureXsd("jpk_ewp4", dir);
export const ensureKeduXsd = (dir?: string) => ensureXsd("kedu57", dir);
