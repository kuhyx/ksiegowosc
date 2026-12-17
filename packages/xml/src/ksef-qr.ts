// KOD I: the KSeF QR link printed on an invoice (ksef-docs kody-qr.md). Anyone who scans it can check
// the invoice in KSeF and fetch it. The TEST host's link by default; the live one comes from ksef-live.ts.
import { createHash } from "node:crypto";

export const KSEF_QR_TEST = "https://qr-test.ksef.mf.gov.pl";

/** {host}/invoice/{seller NIP}/{P_1 as DD-MM-YYYY}/{SHA-256 of the XML file, Base64URL}. */
export function invoiceQrLink(sellerNip: string, issueDate: string, xml: string | Uint8Array, host = KSEF_QR_TEST): string {
  if (!/^\d{10}$/.test(sellerNip)) throw new Error(`seller NIP must have 10 digits: ${sellerNip}`);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(issueDate);
  if (!m) throw new Error(`issue date must be YYYY-MM-DD: ${issueDate}`);
  const hash = createHash("sha256").update(typeof xml === "string" ? Buffer.from(xml, "utf8") : xml).digest("base64url");
  return `${host}/invoice/${sellerNip}/${m[3]}-${m[2]}-${m[1]}/${hash}`;
}

/** The text under the QR: the KSeF number once KSeF gave it, else OFFLINE. */
export const qrLabel = (ksefNumber?: string) => ksefNumber || "OFFLINE";
