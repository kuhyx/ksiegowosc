// KSeF 2.0 invoice crypto (ksef-docs sesja-interaktywna.md): AES-256-CBC with PKCS#7 padding for the invoice,
// the AES key locked with RSAES-OAEP (MGF1 SHA-256, hash SHA-256) under the MF cert for "SymmetricKeyEncryption".
// Pure: no network here. The cert list comes from GET /security/public-key-certificates on the TEST host only.
import { X509Certificate, constants, createCipheriv, createHash, publicEncrypt, randomBytes } from "node:crypto";

export interface MfCert { certificate: string; validFrom: string; validTo: string; usage: string[]; publicKeyId?: string }

/** The MF cert for this use that is valid at `now`; the newest when there are more. */
export function pickCert(certs: MfCert[], usage: "SymmetricKeyEncryption" | "KsefTokenEncryption", now = new Date()): MfCert {
  const ok = certs
    .filter((c) => c.usage.includes(usage) && new Date(c.validFrom) <= now && now < new Date(c.validTo))
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  if (!ok[0]) throw new Error(`no valid MF cert for ${usage}`);
  return ok[0];
}

export const sha256b64 = (b: Uint8Array) => createHash("sha256").update(b).digest("base64");

export interface SessionKey { key: Buffer; iv: Buffer }
export const newSessionKey = (): SessionKey => ({ key: randomBytes(32), iv: randomBytes(16) });

/** The `encryption` block of POST /sessions/online. */
export function encryptionInfo(k: SessionKey, cert: MfCert) {
  const pem = new X509Certificate(Buffer.from(cert.certificate, "base64")).publicKey;
  const locked = publicEncrypt({ key: pem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, k.key);
  return {
    encryptedSymmetricKey: locked.toString("base64"),
    initializationVector: k.iv.toString("base64"),
    ...(cert.publicKeyId ? { publicKeyId: cert.publicKeyId } : {}),
  };
}

/** The body of POST /sessions/online/{ref}/invoices for one invoice XML. */
export function invoicePayload(xml: Uint8Array, k: SessionKey) {
  const c = createCipheriv("aes-256-cbc", k.key, k.iv); // node pads with PKCS#7 by default
  const enc = Buffer.concat([c.update(xml), c.final()]);
  return {
    invoiceHash: sha256b64(xml), invoiceSize: xml.length,
    encryptedInvoiceHash: sha256b64(enc), encryptedInvoiceSize: enc.length,
    encryptedInvoiceContent: enc.toString("base64"),
  };
}
