// Offline checks of the JPK package: ZIP, AES, RSA round trip, AuthData vs SIG-2008, shape vs the MF sample.
import { describe, expect, test } from "bun:test";
import { X509Certificate, createDecipheriv, createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { gr } from "@ksiegowosc/domain";
import { type AuthData, GATE_DIR, buildAuthData, crc32, formCodeOf, mfLiveKeyPem, mfTestKeyPem, packJpk, zipOne } from "./jpk-pack";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pub = publicKey.export({ type: "spki", format: "pem" }).toString();
const decrypt = (key: Uint8Array, iv: Uint8Array, b: Uint8Array) => {
  const d = createDecipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([d.update(b), d.final()]);
};
function unzipOne(z: Uint8Array): { name: string; data: Buffer } {
  const b = Buffer.from(z);
  expect(b.readUInt32LE(0)).toBe(0x04034b50);
  const [crc, csize, usize, nlen] = [b.readUInt32LE(14), b.readUInt32LE(18), b.readUInt32LE(22), b.readUInt16LE(26)];
  const name = b.subarray(30, 30 + nlen).toString("utf8");
  const data = inflateRawSync(b.subarray(30 + nlen, 30 + nlen + csize));
  expect(data.length).toBe(usize);
  expect(crc32(data)).toBe(crc);
  return { name, data };
}

const XML = `<?xml version="1.0" encoding="UTF-8"?>\n<JPK xmlns="x"><Naglowek><KodFormularza kodSystemowy="JPK_V7M (3)" wersjaSchemy="1-0E">JPK_VAT</KodFormularza></Naglowek><Ł>zażółć</Ł></JPK>\n`;
const FAKE: AuthData = { nip: "1111111111", firstName: "Jan", lastName: "Testowy", birthDate: "1980-01-01", income: gr(1234567) };

describe("zip", () => {
  test("crc32 matches the known check value", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });

  test("one entry round trips, and unzip -t accepts it", () => {
    const z = zipOne("JPK_V7M_2026-11.xml", Buffer.from(XML), new Date(2026, 11, 20, 10, 0, 0));
    expect(unzipOne(z)).toEqual({ name: "JPK_V7M_2026-11.xml", data: Buffer.from(XML) });
    const unzip = Bun.which("unzip");
    if (unzip) {
      const f = join(mkdtempSync(join(tmpdir(), "jpkzip-")), "a.zip");
      writeFileSync(f, z);
      const p = Bun.spawnSync([unzip, "-p", f]);
      expect(p.exitCode).toBe(0);
      expect(p.stdout.toString()).toBe(XML);
    }
  });
});

describe("packJpk", () => {
  const key = Buffer.alloc(32, 7), iv = Buffer.alloc(16, 9);
  const p = packJpk({ xml: XML, fileName: "JPK_V7M_2026-11.xml", ...formCodeOf(XML), gateKeyPem: pub, auth: FAKE, key, iv });

  test("reads the form code from the JPK", () => {
    expect(formCodeOf(XML)).toEqual({ formCode: "JPK_VAT", systemCode: "JPK_V7M (3)", schemaVersion: "1-0E" });
    expect(() => formCodeOf("<JPK/>")).toThrow();
  });

  test("the part decrypts to a ZIP holding the exact XML; sums and sizes match", () => {
    const zip = decrypt(key, iv, p.part.bytes);
    expect(unzipOne(zip).data.toString("utf8")).toBe(XML);
    expect(p.part.fileName).toBe("JPK_V7M_2026-11.xml.zip.aes");
    expect(p.part.md5).toBe(createHash("md5").update(p.part.bytes).digest("base64"));
    expect(p.initUpload).toContain(`<ContentLength>${Buffer.byteLength(XML)}</ContentLength>`);
    expect(p.initUpload).toContain(`<ContentLength>${p.part.bytes.length}</ContentLength>`);
    expect(p.initUpload).toContain(createHash("sha256").update(XML).digest("base64"));
    expect(p.initUpload).toContain(`<IV bytes="16" encoding="Base64">${iv.toString("base64")}</IV>`);
  });

  test.skipIf(!Bun.which("openssl"))("the RSA-locked key opens with the private key (PKCS#1 v1.5)", () => {
    const locked = /<EncryptionKey[^>]*>([^<]+)</.exec(p.initUpload)![1]!;
    // Node refuses PKCS#1 v1.5 decryption (Marvin attack), so openssl does the check.
    const dir = mkdtempSync(join(tmpdir(), "jpkrsa-"));
    writeFileSync(join(dir, "k.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));
    const o = Bun.spawnSync(["openssl", "pkeyutl", "-decrypt", "-inkey", join(dir, "k.pem"), "-pkeyopt", "rsa_padding_mode:pkcs1"],
      { stdin: Buffer.from(locked, "base64") });
    expect(o.exitCode).toBe(0);
    expect(Buffer.compare(o.stdout, key)).toBe(0);
  });

  test("AuthData decrypts with the same key and IV to the SIG-2008 document", () => {
    const enc = /<AuthData>([^<]+)</.exec(p.initUpload)![1]!;
    expect(decrypt(key, iv, Buffer.from(enc, "base64")).toString("utf8")).toBe(buildAuthData(FAKE));
    expect(buildAuthData(FAKE)).toContain("<podp:Kwota>12345.67</podp:Kwota>");
  });

  test("the metadata keeps the element order of the MF sample, with AuthData last", () => {
    const tags = (x: string) => [...x.matchAll(/<([A-Za-z]+)[\s>/]/g)].map((m) => m[1]);
    const sample = readFileSync(join(GATE_DIR, "initupload-sample.xml"), "utf8");
    expect(tags(p.initUpload)).toEqual([...tags(sample), "AuthData"]);
    const noAuth = packJpk({ xml: XML, fileName: "JPK_V7M_2026-11.xml", ...formCodeOf(XML), gateKeyPem: pub });
    expect(tags(noAuth.initUpload)).toEqual(tags(sample));
  });

  test("a fresh key and IV each time, and the MF test key works", () => {
    const a = packJpk({ xml: XML, fileName: "jpk01.xml", ...formCodeOf(XML), gateKeyPem: mfTestKeyPem() });
    const b = packJpk({ xml: XML, fileName: "jpk01.xml", ...formCodeOf(XML), gateKeyPem: mfTestKeyPem() });
    expect(Buffer.compare(a.secret.key, b.secret.key)).not.toBe(0);
    expect(Buffer.compare(a.secret.iv, b.secret.iv)).not.toBe(0);
    expect(a.sha256).toBe(b.sha256);
  });

  test("bad input stops", () => {
    const base = { xml: XML, ...formCodeOf(XML), gateKeyPem: pub };
    expect(() => packJpk({ ...base, fileName: "a b.xml" })).toThrow();
    expect(() => packJpk({ ...base, fileName: "x".repeat(50) + ".xml" })).toThrow(); // part name > 55
    expect(() => packJpk({ ...base, fileName: "jpk01.xml", xml: "﻿" + XML })).toThrow();
    expect(() => buildAuthData({ ...FAKE, pesel: "80010112345" })).toThrow();
  });
});

describe("files in schema/jpk-gate", () => {
  test("match SHA256SUMS", () => {
    const sums = readFileSync(join(GATE_DIR, "SHA256SUMS"), "utf8").trim().split("\n").map((l) => l.split(/\s+/));
    expect(sums.length).toBe(4);
    for (const [sum, name] of sums) expect(createHash("sha256").update(readFileSync(join(GATE_DIR, name!))).digest("hex")).toBe(sum!);
  });

  test("the live key: the MF's (jpk@mf.gov.pl, Certum), 2048-bit RSA, good from 2025-07-07 to 2027-07-07", () => {
    const c = new X509Certificate(mfLiveKeyPem());
    expect(c.subject).toContain("CN=jpk@mf.gov.pl");
    expect(c.issuer).toContain("Certum");
    expect(c.publicKey.asymmetricKeyDetails?.modulusLength).toBe(2048);
    expect([new Date(c.validFrom).toISOString().slice(0, 10), new Date(c.validTo).toISOString().slice(0, 10)]).toEqual(["2025-07-07", "2027-07-07"]);
  });

  const xmllint = Bun.which("xmllint");
  test.skipIf(!xmllint)("AuthData validates against SIG-2008_v2-0.xsd; a bad NIP does not", () => {
    const run = (xml: string) =>
      Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", join(GATE_DIR, "SIG-2008_v2-0.xsd"), "-"], { stdin: Buffer.from(xml) });
    expect(run(buildAuthData(FAKE)).exitCode).toBe(0);
    expect(run(buildAuthData({ ...FAKE, nip: undefined, pesel: "80010112345" })).exitCode).toBe(0);
    expect(run(buildAuthData({ ...FAKE, nip: "0123456789" })).exitCode).not.toBe(0);
  });
});
