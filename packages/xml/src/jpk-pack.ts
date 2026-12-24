// Packs a JPK for the MF gate (spec "Specyfikacja interfejsów usług JPK" 5.2.0, note docs/legal/jpk-bramka.md):
// XML -> one-entry ZIP (deflate) -> AES-256-CBC/PKCS#7 with a fresh key and IV -> InitUpload metadata,
// with the AES key locked by the gate's RSA key (PKCS#1 v1.5) and optional AuthData (SIG-2008_v2-0.xsd).
// Pure apart from randomBytes; no network here (see jpk-gate.ts).
import { constants, createCipheriv, createHash, createPublicKey, publicEncrypt, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { type Grosze, formatPln } from "@ksiegowosc/domain";

export const GATE_DIR = join(import.meta.dir, "../schema/jpk-gate");
/** The MF key of the TEST gate. */
export const mfTestKeyPem = () => readFileSync(join(GATE_DIR, "mf-test-key.pem"), "utf8");
/** The MF key of the live gate (podatki.gov.pl, "certyfikat produkcyjny - od 18.07.2025"), good to 2027-07-07. */
export const mfLiveKeyPem = () => readFileSync(join(GATE_DIR, "mf-live-key.pem"), "utf8");

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

// ---- ZIP (APPNOTE 6.3: local header, data, central directory, end record) ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** DOS date and time of `at` (local fields, 2-second steps). */
function dosTime(at: Date): [number, number] {
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  return [time, date];
}

/** A ZIP with one DEFLATE entry. */
export function zipOne(name: string, data: Uint8Array, at = new Date()): Uint8Array {
  const nameBytes = Buffer.from(name, "utf8");
  const packed = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const [time, date] = dosTime(at);
  // Fields shared by the local and the central header, from "version needed" to "name length".
  const common = Buffer.alloc(26);
  common.writeUInt16LE(20, 0); // version needed: 2.0 (deflate)
  common.writeUInt16LE(0x0800, 2); // flag bit 11: the name is UTF-8
  common.writeUInt16LE(8, 4); // method: deflate
  common.writeUInt16LE(time, 6);
  common.writeUInt16LE(date, 8);
  common.writeUInt32LE(crc, 10);
  common.writeUInt32LE(packed.length, 14);
  common.writeUInt32LE(data.length, 18);
  common.writeUInt16LE(nameBytes.length, 22);
  common.writeUInt16LE(0, 24); // extra length
  const local = Buffer.concat([u32(0x04034b50), common, nameBytes]);
  const central = Buffer.concat([
    u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(0), nameBytes,
  ]); // made by 2.0, then comment len, disk, internal attrs, external attrs, local header offset 0
  const end = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(1), u16(1), u32(central.length), u32(local.length + packed.length), u16(0),
  ]);
  return Buffer.concat([local, packed, central, end]);
}
function u16(n: number) { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }
function u32(n: number) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }

// ---- AuthData (SIG-2008_v2-0.xsd) ----

export interface AuthData {
  /** NIP or PESEL: the schema takes one of the two. */
  nip?: string;
  pesel?: string;
  firstName: string;
  lastName: string;
  birthDate: string; // YYYY-MM-DD
  /** Przychód from the PIT return for the year two years before the filing year. */
  income: Grosze;
}

export const SIG_NS = "http://e-deklaracje.mf.gov.pl/Repozytorium/Definicje/Podpis/";

export function buildAuthData(a: AuthData): string {
  if (!!a.nip === !!a.pesel) throw new Error("AuthData needs a NIP or a PESEL, not both");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.birthDate)) throw new Error(`birth date must be YYYY-MM-DD: ${a.birthDate}`);
  if (a.income < 0) throw new Error("AuthData income cannot be below zero");
  const id = a.nip ? `<podp:NIP>${esc(a.nip)}</podp:NIP>` : `<podp:PESEL>${esc(a.pesel!)}</podp:PESEL>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<podp:DaneAutoryzujace xmlns:podp="${SIG_NS}">` +
    `${id}<podp:ImiePierwsze>${esc(a.firstName)}</podp:ImiePierwsze><podp:Nazwisko>${esc(a.lastName)}</podp:Nazwisko>` +
    `<podp:DataUrodzenia>${a.birthDate}</podp:DataUrodzenia><podp:Kwota>${formatPln(a.income)}</podp:Kwota>` +
    `</podp:DaneAutoryzujace>`;
}

// ---- the package ----

export function aesEncrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const c = createCipheriv("aes-256-cbc", key, iv); // Node pads with PKCS#7 by default
  return Buffer.concat([c.update(data), c.final()]);
}

export interface PackInput {
  xml: string;
  /** The JPK file name, [a-zA-Z0-9_.-]{5,55}, e.g. JPK_V7M_2026-11.xml. */
  fileName: string;
  /** KodFormularza attributes of the JPK. */
  systemCode: string;
  schemaVersion: string;
  formCode?: string;
  /** PEM certificate or public key of the gate. */
  gateKeyPem: string;
  auth?: AuthData;
  /** For tests only; a real send takes fresh random values. */
  key?: Uint8Array;
  iv?: Uint8Array;
  at?: Date;
}

export interface Packed {
  initUpload: string;
  /** The encrypted ZIP, sent as part 1. */
  part: { fileName: string; bytes: Uint8Array; md5: string };
  /** SHA-256 (Base64) of the JPK XML: the gate finds duplicates by it. */
  sha256: string;
  /** The AES key and IV: keep them in memory only. */
  secret: { key: Uint8Array; iv: Uint8Array };
}

const FILE_NAME = /^[a-zA-Z0-9_.-]{5,55}$/;

export function packJpk(p: PackInput): Packed {
  if (!FILE_NAME.test(p.fileName)) throw new Error(`file name must match ${FILE_NAME}: ${p.fileName}`);
  const partName = `${p.fileName}.zip.aes`;
  if (!FILE_NAME.test(partName)) throw new Error(`part name too long: ${partName}`);
  const key = p.key ?? randomBytes(32);
  const iv = p.iv ?? randomBytes(16);
  if (key.length !== 32 || iv.length !== 16) throw new Error("AES-256 needs a 32-byte key and a 16-byte IV");

  const plain = Buffer.from(p.xml, "utf8");
  if (plain[0] === 0xef && plain[1] === 0xbb && plain[2] === 0xbf) throw new Error("drop the BOM from the XML");
  const sha256 = createHash("sha256").update(plain).digest("base64");
  const bytes = aesEncrypt(key, iv, zipOne(p.fileName, plain, p.at));
  const md5 = createHash("md5").update(bytes).digest("base64");
  const pub = createPublicKey(p.gateKeyPem); // a PEM key or a certificate
  const lockedKey = publicEncrypt({ key: pub, padding: constants.RSA_PKCS1_PADDING }, key);
  const authData = p.auth ? b64(aesEncrypt(key, iv, Buffer.from(buildAuthData(p.auth), "utf8"))) : undefined;

  const initUpload = `<?xml version="1.0" encoding="utf-8"?>
<InitUpload xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns="http://e-dokumenty.mf.gov.pl">
  <DocumentType>JPK</DocumentType>
  <Version>01.02.01.20160617</Version>
  <EncryptionKey algorithm="RSA" mode="ECB" padding="PKCS#1" encoding="Base64">${b64(lockedKey)}</EncryptionKey>
  <DocumentList>
    <Document>
      <FormCode systemCode="${esc(p.systemCode)}" schemaVersion="${esc(p.schemaVersion)}">${esc(p.formCode ?? "JPK_VAT")}</FormCode>
      <FileName>${p.fileName}</FileName>
      <ContentLength>${plain.length}</ContentLength>
      <HashValue algorithm="SHA-256" encoding="Base64">${sha256}</HashValue>
      <FileSignatureList filesNumber="1">
        <Packaging>
          <SplitZip type="split" mode="zip" />
        </Packaging>
        <Encryption>
          <AES size="256" block="16" mode="CBC" padding="PKCS#7">
            <IV bytes="16" encoding="Base64">${b64(iv)}</IV>
          </AES>
        </Encryption>
        <FileSignature>
          <OrdinalNumber>1</OrdinalNumber>
          <FileName>${partName}</FileName>
          <ContentLength>${bytes.length}</ContentLength>
          <HashValue algorithm="MD5" encoding="Base64">${md5}</HashValue>
        </FileSignature>
      </FileSignatureList>
    </Document>
  </DocumentList>${authData ? `\n  <AuthData>${authData}</AuthData>` : ""}
</InitUpload>
`;
  return { initUpload, part: { fileName: partName, bytes, md5 }, sha256, secret: { key, iv } };
}

/** systemCode and schemaVersion as written in the JPK's own KodFormularza. */
export function formCodeOf(xml: string): { formCode: string; systemCode: string; schemaVersion: string } {
  const m = /<(?:\w+:)?KodFormularza\b([^>]*)>([^<]+)</.exec(xml);
  const attr = (n: string) => m && new RegExp(`${n}="([^"]+)"`).exec(m[1]!)?.[1];
  const systemCode = attr("kodSystemowy"), schemaVersion = attr("wersjaSchemy");
  if (!m || !systemCode || !schemaVersion) throw new Error("no KodFormularza with kodSystemowy and wersjaSchemy");
  return { formCode: m[2]!.trim(), systemCode, schemaVersion };
}
