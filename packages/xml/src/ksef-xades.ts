// KSeF TEST login: a self-signed cert for a FAKE NIP and a XAdES-BES enveloped signature of the AuthTokenRequest
// (ksef-docs auth/podpis-xades.md, auth/subject-identifier-type-certificate-subject.md). Self-signed certs work
// on the TEST host only; the docs say to use random NIPs there. We write each XML byte ourselves, in canonical
// form (exc-c14n), so the digests need no XML library. `xmlsec1 --verify` checks it in the test.
import { X509Certificate, createHash, createSign, randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DS = "http://www.w3.org/2000/09/xmldsig#";
const XADES = "http://uri.etsi.org/01903/v1.3.2#";
const EXC = "http://www.w3.org/2001/10/xml-exc-c14n#";
const SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256";
const RSA256 = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";

/** A random NIP with a right check digit, for a made-up firm on the TEST host. */
export function fakeNip(rand: (n: number) => number = (n) => randomInt(n)): string {
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  for (;;) {
    const d = [1 + rand(9), ...Array.from({ length: 8 }, () => rand(10))];
    const c = d.reduce((s, x, i) => s + x * w[i]!, 0) % 11;
    if (c !== 10) return d.join("") + c;
  }
}

export interface TestCert { keyPem: string; certPem: string; certB64: string }

/** A self-signed RSA-2048 cert of a made-up person with serialNumber TINPL-<nip> (2.5.4.5). */
export function selfSignedCert(nip: string): TestCert {
  const d = mkdtempSync(join(tmpdir(), "ksef-cert-"));
  try {
    const key = join(d, "k.pem"), crt = join(d, "c.pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "30",
      "-subj", `/GN=Jan/SN=Testowy/serialNumber=TINPL-${nip}/CN=Jan Testowy/C=PL`], { stdio: "pipe" });
    const certPem = readFileSync(crt, "utf8");
    return { keyPem: readFileSync(key, "utf8"), certPem, certB64: certPem.replace(/-----[^-]+-----|\s/g, "") };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const b64sha = (s: string | Buffer) => createHash("sha256").update(s).digest("base64");

export function authTokenRequest(challenge: string, nip: string): string {
  return `<AuthTokenRequest xmlns="http://ksef.mf.gov.pl/auth/token/2.0"><Challenge>${esc(challenge)}</Challenge>` +
    `<ContextIdentifier><Nip>${nip}</Nip></ContextIdentifier>` +
    `<SubjectIdentifierType>certificateSubject</SubjectIdentifierType></AuthTokenRequest>`;
}

/** The signed AuthTokenRequest, ready for POST /auth/xades-signature. */
export function signAuthRequest(challenge: string, nip: string, cert: TestCert, now = new Date()): string {
  const x = new X509Certificate(cert.certPem);
  const issuer = x.issuer.split("\n").reverse().join(",");
  const serial = BigInt(`0x${x.serialNumber}`).toString(10);
  const time = now.toISOString().replace(/\.\d+Z$/, "Z");
  const certDigest = b64sha(Buffer.from(cert.certB64, "base64"));
  // ds elements inside SignedProperties: in the canonical form each one declares ds itself (exc-c14n).
  const sp = (ns: string) =>
    `<xades:SignedProperties${ns} Id="SignedProperties"><xades:SignedSignatureProperties>` +
    `<xades:SigningTime>${time}</xades:SigningTime><xades:SigningCertificate><xades:Cert><xades:CertDigest>` +
    `<ds:DigestMethod${ns ? ` xmlns:ds="${DS}"` : ""} Algorithm="${SHA256}"></ds:DigestMethod>` +
    `<ds:DigestValue${ns ? ` xmlns:ds="${DS}"` : ""}>${certDigest}</ds:DigestValue></xades:CertDigest>` +
    `<xades:IssuerSerial><ds:X509IssuerName${ns ? ` xmlns:ds="${DS}"` : ""}>${esc(issuer)}</ds:X509IssuerName>` +
    `<ds:X509SerialNumber${ns ? ` xmlns:ds="${DS}"` : ""}>${serial}</ds:X509SerialNumber></xades:IssuerSerial>` +
    `</xades:Cert></xades:SigningCertificate></xades:SignedSignatureProperties></xades:SignedProperties>`;
  const body = authTokenRequest(challenge, nip);
  const docDigest = b64sha(body);
  const propsDigest = b64sha(sp(` xmlns:xades="${XADES}"`));
  const si = (ns: string) =>
    `<ds:SignedInfo${ns}><ds:CanonicalizationMethod Algorithm="${EXC}"></ds:CanonicalizationMethod>` +
    `<ds:SignatureMethod Algorithm="${RSA256}"></ds:SignatureMethod>` +
    `<ds:Reference Id="RefDoc" URI=""><ds:Transforms><ds:Transform Algorithm="${DS}enveloped-signature"></ds:Transform>` +
    `<ds:Transform Algorithm="${EXC}"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="${SHA256}"></ds:DigestMethod>` +
    `<ds:DigestValue>${docDigest}</ds:DigestValue></ds:Reference>` +
    `<ds:Reference Type="http://uri.etsi.org/01903#SignedProperties" URI="#SignedProperties"><ds:Transforms>` +
    `<ds:Transform Algorithm="${EXC}"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="${SHA256}"></ds:DigestMethod>` +
    `<ds:DigestValue>${propsDigest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
  const value = createSign("RSA-SHA256").update(si(` xmlns:ds="${DS}"`)).sign(cert.keyPem, "base64");
  const sig =
    `<ds:Signature xmlns:ds="${DS}" Id="Signature">${si("")}<ds:SignatureValue>${value}</ds:SignatureValue>` +
    `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${cert.certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>` +
    `<ds:Object><xades:QualifyingProperties xmlns:xades="${XADES}" Target="#Signature">${sp("")}` +
    `</xades:QualifyingProperties></ds:Object></ds:Signature>`;
  return `<?xml version="1.0" encoding="utf-8"?>\n${body.replace("</AuthTokenRequest>", `${sig}</AuthTokenRequest>`)}`;
}
