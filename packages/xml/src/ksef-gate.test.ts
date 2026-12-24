import { expect, test } from "bun:test";
import { constants, createDecipheriv, createHash, privateDecrypt } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { KSEF_TEST_API, KsefError, KsefTestClient, assertKsefTestHost, checkKsefUpo, readKsefUpo, sendInvoices, sendOneInvoice } from "./ksef-gate";
import { fakeNip, selfSignedCert } from "./ksef-xades";

const ROOT = join(import.meta.dir, "../../..");
// Built from parts, so the scan below does not trip on this file.
const DOMAIN = ["ksef", "mf", "gov", "pl"].join(".");
const PRE = ["api-demo", DOMAIN].join("."), LIVE = ["api", DOMAIN].join(".");

test("only the KSeF TEST host passes the lock", () => {
  expect(assertKsefTestHost(KSEF_TEST_API + "auth/challenge").hostname).toBe("api-test." + DOMAIN);
  for (const bad of [`https://${PRE}/v2/`, `https://${LIVE}/v2/`, `https://ksef.${["mf", "gov", "pl"].join(".")}/`,
    `http://api-test.${DOMAIN}/v2/`, `https://api-test.${DOMAIN}:8443/v2/`, `https://api-test.${DOMAIN}.evil.example/`,
    `https://user:pw@api-test.${DOMAIN}/`])
    expect(() => assertKsefTestHost(bad)).toThrow(/refused/);
  expect(() => new KsefTestClient(fetch, `https://${LIVE}/v2/`)).toThrow(/refused/);
});

// The allowed exceptions: the XML namespace of AuthTokenRequest, a name and not a server we call; and the
// TEST host of the QR link we print on an invoice (ksef-qr.ts), which we never call either.
const NS_AUTH = "http://" + DOMAIN + "/auth/token/2.0";
const QR_TEST = "qr-test." + DOMAIN;

test("no KSeF host but the TEST one appears anywhere in our code", () => {
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n.startsWith(".")) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|js|json|sh)$/.test(n))
        for (const m of readFileSync(p, "utf8").matchAll(/(\w+:\/\/)?([a-z0-9.-]*ksef\.mf\.gov\.pl)(\/[\w./-]*)?/gi))
          if (!["api-test." + DOMAIN, QR_TEST].includes(m[2]!.toLowerCase()) && m[0] !== NS_AUTH) hits.push(`${p}: ${m[0]}`);
    }
  };
  for (const d of ["packages", "tools"]) walk(join(ROOT, d));
  expect(hits).toEqual([]);
});

test("reads the MF's sample UPO", () => {
  const xml = readFileSync(join(import.meta.dir, "../schema/ksef/upo-faktura-kontekst-id-nip.xml"), "utf8");
  expect(readKsefUpo(xml)).toEqual({
    receiver: "Ministerstwo Finansów - środowisko testowe (TE)", session: "36950822-93-9D5A28BFDA-47C899773E-5C",
    contextNip: "5265877635", form: "FA (3)", sellerNip: "5265877635", ksefNumber: "5265877635-20250916-0200A0D6723E-C2",
    invoiceNumber: "FA/XVQUD-9997622510/04/2027", hash: "GZMGNVzs3krF6URKgvaw77OOeG3nJ+WGziT5xguliQ8=",
  });
  const want = { session: "36950822-93-9D5A28BFDA-47C899773E-5C", nip: "5265877635",
    hash: "GZMGNVzs3krF6URKgvaw77OOeG3nJ+WGziT5xguliQ8=", number: "FA/XVQUD-9997622510/04/2027" };
  expect(checkKsefUpo(xml, want).ksefNumber).toBe("5265877635-20250916-0200A0D6723E-C2");
  expect(() => checkKsefUpo(xml, { ...want, hash: "x" })).toThrow(/hash/);
  expect(() => checkKsefUpo(xml.replace("środowisko testowe (TE)", "środowisko produkcyjne"), want)).toThrow(/TEST/);
});

const upoFor = (session: string, nip: string, number: string, hash: string, i = 0) =>
  `<?xml version="1.0" encoding="utf-8"?><Potwierdzenie xmlns="http://upo.schematy.mf.gov.pl/KSeF/v4-3">` +
  `<NazwaPodmiotuPrzyjmujacego>Ministerstwo Finansów - środowisko testowe (TE)</NazwaPodmiotuPrzyjmujacego>` +
  `<NumerReferencyjnySesji>${session}</NumerReferencyjnySesji><Uwierzytelnienie><IdKontekstu><Nip>${nip}</Nip>` +
  `</IdKontekstu></Uwierzytelnienie><KodFormularza>FA (3)</KodFormularza><Dokument><NipSprzedawcy>${nip}</NipSprzedawcy>` +
  `<NumerKSeFDokumentu>${nip}-20261202-0123456789A${i}-CD</NumerKSeFDokumentu><NumerFaktury>${number}</NumerFaktury>` +
  `<SkrotDokumentu>${hash}</SkrotDokumentu></Dokument></Potwierdzenie>`;

/** A fake KSeF TEST server. It decrypts what we send; invoice numbers in `refuse` get code 450. */
function fakeKsef(nip: string, mf: ReturnType<typeof selfSignedCert>, refuse: string[] = []) {
  const SES = "20261202-SO-1111111111-2222222222-AA";
  const inv = (i: number) => `20261202-EE-333333333${i}-4444444444-BB`;
  const st = { seen: [] as string[], got: [] as string[], hashes: [] as string[], closed: false, SES, inv };
  let aes: { key: Buffer; iv: Buffer } | undefined, polls = 0;
  const ok = (b: unknown, status = 200) => new Response(typeof b === "string" ? b : JSON.stringify(b), { status });
  const numOf = (x: string) => /<P_2>([^<]+)</.exec(x)?.[1] ?? "";
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url), p = u.pathname.replace("/v2/", ""), m = init?.method ?? "GET";
    const auth = (init?.headers as Record<string, string>).Authorization;
    st.seen.push(`${m} ${p}`);
    expect(u.hostname).toBe("api-test." + DOMAIN);
    if (p === "auth/challenge") return ok({ challenge: "20261202-CR-AAAAAAAAAA-BBBBBBBBBB-01", timestamp: "x" });
    if (p === "auth/xades-signature") {
      expect(u.searchParams.get("verifyCertificateChain")).toBe("false");
      expect(String(init!.body)).toContain(`<Nip>${nip}</Nip>`);
      expect(String(init!.body)).toContain("<ds:SignatureValue>");
      return ok({ referenceNumber: "20261202-AU-5555555555-6666666666-CC", authenticationToken: { token: "auth-jwt" } }, 202);
    }
    if (p.startsWith("auth/rev2/")) {
      expect(auth).toBe("Bearer auth-jwt");
      return ok({ status: polls++ ? { code: 200, description: "ok" } : { code: 100, description: "w toku" } });
    }
    if (p === "auth/token/redeem") return ok({ accessToken: { token: "access-jwt" } });
    if (p === "security/public-key-certificates")
      return ok([{ certificate: mf.certB64, validFrom: "2020-01-01T00:00:00Z", validTo: "2099-01-01T00:00:00Z",
        usage: ["SymmetricKeyEncryption"], publicKeyId: "k1" }]);
    expect(auth).toBe("Bearer access-jwt");
    if (p === "sessions/online") {
      const b = JSON.parse(String(init!.body));
      expect(b.formCode).toEqual({ systemCode: "FA (3)", schemaVersion: "1-0E", value: "FA" });
      expect(b.encryption.publicKeyId).toBe("k1");
      aes = { key: privateDecrypt({ key: mf.keyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
        Buffer.from(b.encryption.encryptedSymmetricKey, "base64")), iv: Buffer.from(b.encryption.initializationVector, "base64") };
      return ok({ referenceNumber: SES, validUntil: "later" }, 201);
    }
    if (p === `sessions/online/${SES}/invoices`) {
      const b = JSON.parse(String(init!.body)), d = createDecipheriv("aes-256-cbc", aes!.key, aes!.iv);
      const got = Buffer.concat([d.update(Buffer.from(b.encryptedInvoiceContent, "base64")), d.final()]).toString("utf8");
      const hash = createHash("sha256").update(got).digest("base64");
      expect(b.invoiceHash).toBe(hash);
      st.got.push(got), st.hashes.push(hash);
      return ok({ referenceNumber: inv(st.got.length - 1) }, 202);
    }
    const i = Number(/EE-333333333(\d)/.exec(p)?.[1] ?? -1), x = st.got[i] ?? "", n = numOf(x);
    if (p === `sessions/${SES}/invoices/${inv(i)}`)
      return ok(refuse.includes(n)
        ? { ordinalNumber: i + 1, referenceNumber: inv(i), invoiceHash: st.hashes[i], status: { code: 450, description: "Błąd", details: ["zła faktura"] } }
        : { ordinalNumber: i + 1, referenceNumber: inv(i), invoiceHash: st.hashes[i], ksefNumber: `${nip}-20261202-0123456789A${i}-CD`,
          status: { code: 200, description: "Sukces" } });
    if (p === `sessions/online/${SES}/close`) return (st.closed = true), new Response(null, { status: 204 });
    if (p === `sessions/${SES}/invoices/${inv(i)}/upo`) return ok(upoFor(SES, nip, n, st.hashes[i]!, i));
    if (p === `sessions/${SES}`) return ok({ status: { code: 200, description: "ok" }, upo: { pages: [{ referenceNumber: "UPO-0000000001" }] } });
    if (p === `sessions/${SES}/upo/UPO-0000000001`) return ok("<Potwierdzenie/>");
    return ok("nope", 404);
  };
  return { fetch: fetch as typeof globalThis.fetch, st };
}

test("the whole flow against a fake TEST server: it gets our real invoice bytes and a signed login", async () => {
  const nip = fakeNip(), cert = selfSignedCert(nip), mf = selfSignedCert(fakeNip());
  const number = "FA/1/12/2026", invoice = `<Faktura>zażółć ${nip}<P_2>${number}</P_2></Faktura>`;
  const { fetch, st } = fakeKsef(nip, mf), { SES } = st, INV = st.inv(0);
  const r = await sendOneInvoice(new KsefTestClient(fetch), nip, cert, invoice, number, { everyMs: 1 });
  expect(st.got).toEqual([invoice]);
  expect(st.closed).toBe(true);
  expect(r.upoFacts.ksefNumber).toBe(`${nip}-20261202-0123456789A0-CD`);
  expect(r.sessionUpo).toBe("<Potwierdzenie/>");
  expect(st.seen).toEqual(["POST auth/challenge", "POST auth/xades-signature", "GET auth/rev2/20261202-AU-5555555555-6666666666-CC",
    "GET auth/rev2/20261202-AU-5555555555-6666666666-CC", "POST auth/token/redeem", "GET security/public-key-certificates",
    "POST sessions/online", `POST sessions/online/${SES}/invoices`, `GET sessions/${SES}/invoices/${INV}`,
    `POST sessions/online/${SES}/close`, `GET sessions/${SES}/invoices/${INV}/upo`, `GET sessions/${SES}`,
    `GET sessions/${SES}/upo/UPO-0000000001`]);
});

test("one session carries a whole month; a refusal fails the run after the close", async () => {
  const nip = fakeNip(), cert = selfSignedCert(nip), mf = selfSignedCert(fakeNip());
  const invs = ["1/11/2026", "2/11/2026"].map((number) => ({ number, xml: `<Faktura><P_2>${number}</P_2></Faktura>` }));
  const a = fakeKsef(nip, mf);
  const r = await sendInvoices(new KsefTestClient(a.fetch), nip, cert, invs, { everyMs: 1 });
  expect(a.st.got).toEqual(invs.map((i) => i.xml));
  expect(r.invoices.map((i) => [i.number, i.upoFacts.ksefNumber])).toEqual(
    [["1/11/2026", `${nip}-20261202-0123456789A0-CD`], ["2/11/2026", `${nip}-20261202-0123456789A1-CD`]]);
  expect(a.st.seen.filter((x) => x.startsWith("POST sessions/online")).length).toBe(4); // open, 2 sends, close
  const b = fakeKsef(nip, mf, ["2/11/2026"]);
  await expect(sendInvoices(new KsefTestClient(b.fetch), nip, cert, invs, { everyMs: 1 })).rejects.toThrow(/2\/11\/2026: 450/);
  expect(b.st.closed).toBe(true);
});

test("an unexpected HTTP answer becomes a KsefError with the step, the code and the body", async () => {
  const c = new KsefTestClient(async () => new Response("down for maintenance", { status: 503 }));
  const e = await c.close("tok", "20261203-SO-0000000000-AAAAAAAAAA-01").catch((x) => x);
  expect(e).toBeInstanceOf(KsefError);
  expect([e.step, e.http, e.body, e.message]).toEqual(["close session", 503, "down for maintenance", "close session: HTTP 503 down for maintenance"]);
});
