import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { constants, createDecipheriv, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encryptionInfo, invoicePayload, newSessionKey, pickCert, sha256b64 } from "./ksef-crypto";

// A throwaway self-signed cert stands in for the MF cert; we hold its private key to check the lock.
function fakeMfCert() {
  const d = mkdtempSync(join(tmpdir(), "ksef-")), key = join(d, "k.pem"), crt = join(d, "c.pem");
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(key, privateKey.export({ type: "pkcs8", format: "pem" }));
  execFileSync("openssl", ["req", "-new", "-x509", "-key", key, "-out", crt, "-days", "2", "-subj", "/CN=fake MF"]);
  const der = readFileSync(crt, "utf8").replace(/-----[^-]+-----|\s/g, "");
  return { privateKey, cert: { certificate: der, validFrom: "2026-01-01T00:00:00Z", validTo: "2099-01-01T00:00:00Z", usage: ["SymmetricKeyEncryption"], publicKeyId: "k1" } };
}

test("the AES key opens with the private key (OAEP SHA-256) and the invoice decrypts back", () => {
  const { privateKey, cert } = fakeMfCert();
  const k = newSessionKey();
  const info = encryptionInfo(k, cert);
  expect(info.publicKeyId).toBe("k1");
  const key = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(info.encryptedSymmetricKey, "base64"));
  expect(key.equals(k.key)).toBe(true);
  const xml = Buffer.from("<Faktura>fake</Faktura>");
  const p = invoicePayload(xml, k);
  const enc = Buffer.from(p.encryptedInvoiceContent, "base64");
  expect(p.invoiceSize).toBe(xml.length);
  expect(p.encryptedInvoiceSize % 16).toBe(0);
  expect(p.encryptedInvoiceHash).toBe(sha256b64(enc));
  const d = createDecipheriv("aes-256-cbc", key, Buffer.from(info.initializationVector, "base64"));
  expect(Buffer.concat([d.update(enc), d.final()]).equals(xml)).toBe(true);
});

test("pickCert takes a valid cert of the right use, newest first", () => {
  const c = (usage: string, validFrom: string, validTo = "2099-01-01") => ({ certificate: "", validFrom, validTo, usage: [usage] });
  const certs = [c("KsefTokenEncryption", "2026-01-01"), c("SymmetricKeyEncryption", "2025-01-01"), c("SymmetricKeyEncryption", "2026-06-01"), c("SymmetricKeyEncryption", "2020-01-01", "2021-01-01")];
  expect(pickCert(certs, "SymmetricKeyEncryption", new Date("2026-12-07")).validFrom).toBe("2026-06-01");
  expect(() => pickCert([], "SymmetricKeyEncryption")).toThrow();
});
