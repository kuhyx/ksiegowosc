import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nipValid } from "@ksiegowosc/domain";
import { fakeNip, selfSignedCert, signAuthRequest } from "./ksef-xades";

test("fake NIPs pass the NIP check", () => {
  for (let i = 0; i < 50; i++) expect(nipValid(fakeNip())).toBe(true);
});

test("the signed AuthTokenRequest verifies with xmlsec1 (both references and the signature)", () => {
  const nip = fakeNip(), cert = selfSignedCert(nip);
  const xml = signAuthRequest("20250604-CR-461EA5B000-537A6BA15D-D7", nip, cert, new Date("2026-12-07T19:00:00Z"));
  expect(xml).toContain(`<Nip>${nip}</Nip>`);
  const d = mkdtempSync(join(tmpdir(), "xades-"));
  writeFileSync(join(d, "a.xml"), xml);
  writeFileSync(join(d, "c.pem"), cert.certPem);
  const out = execFileSync("xmlsec1", ["--verify", "--trusted-pem", join(d, "c.pem"),
    "--id-attr:Id", "http://uri.etsi.org/01903/v1.3.2#:SignedProperties", join(d, "a.xml")], { stdio: "pipe" });
  expect(out.toString() + "").toBeDefined(); // xmlsec1 exits non-zero (throws) when a digest or the signature is wrong
  const bad = xml.replace(`<Nip>${nip}</Nip>`, "<Nip>1234563218</Nip>");
  writeFileSync(join(d, "b.xml"), bad);
  expect(() => execFileSync("xmlsec1", ["--verify", "--trusted-pem", join(d, "c.pem"),
    "--id-attr:Id", "http://uri.etsi.org/01903/v1.3.2#:SignedProperties", join(d, "b.xml")], { stdio: "pipe" })).toThrow();
});
