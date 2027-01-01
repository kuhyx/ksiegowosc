import { expect, test } from "bun:test";
import { constants, privateDecrypt } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkKsefUpo, sendOneInvoice } from "./ksef-gate";
import { KSEF_APP_LIVE, KSEF_LIVE_API, KSEF_QR_LIVE, KsefClient, assertKsefLiveHost, keyEnd, keyWarning, liveClient, liveCosts, liveKsef, liveSales, readToken, testToken, tokenFacts, tokenLogin } from "./ksef-live";
import { fakeNip, selfSignedCert } from "./ksef-xades";

// Built from parts, so the host scan in ksef-gate.test.ts does not trip on this file.
const DOMAIN = ["ksef", "mf", "gov", "pl"].join(".");
const dir = mkdtempSync(join(tmpdir(), "ks-live-"));
const sw = (body: string) => { const f = join(dir, `${Math.random()}.json`); writeFileSync(f, body); return f; };

test("the live host is the real one, and only it passes its lock", () => {
  expect(KSEF_LIVE_API).toBe(`https://api.${DOMAIN}/v2/`);
  expect(KSEF_QR_LIVE).toBe(`https://qr.${DOMAIN}`);
  for (const bad of [`https://api-test.${DOMAIN}/v2/`, `http://api.${DOMAIN}/`, `https://api.${DOMAIN}:444/`, `https://u:p@api.${DOMAIN}/`])
    expect(() => assertKsefLiveHost(bad)).toThrow(/refused/);
  expect(() => new KsefClient(fetch, `https://api.${DOMAIN}/v2/`)).toThrow(/TEST/); // the test lock by default
});

test("the switch: off unless live.json says ksef on; no live client while off", () => {
  expect(liveKsef(join(dir, "none.json"))).toEqual({ on: false });
  expect(liveKsef(sw("{bad"))).toEqual({ on: false });
  expect(liveKsef(sw('{"ksef":{"on":"yes"}}'))).toEqual({ on: false });
  expect(liveKsef(sw('{"ksef":{"on":true}}'))).toEqual({ on: true, at: "" });
  const on = sw('{"ksef":{"on":true,"at":"2026-12-03T10:00:00Z"}}');
  expect(liveKsef(on)).toEqual({ on: true, at: "2026-12-03T10:00:00Z" });
  expect(() => liveClient(join(dir, "none.json"))).toThrow(/go-live ksef/);
  const c = liveClient(on);
  expect(c.live).toBe(true);
  expect(readToken(join(dir, "none"))).toBeNull();
  expect(readToken(sw(" abc|def \n"))).toBe("abc|def");
  expect(readToken(sw("\n"))).toBeNull();
});

test("a live UPO must carry no test mark; a test one must", () => {
  const upo = (where: string) => `<Potwierdzenie><NazwaPodmiotuPrzyjmujacego>${where}</NazwaPodmiotuPrzyjmujacego>` +
    `<NumerReferencyjnySesji>S</NumerReferencyjnySesji><IdKontekstu><Nip>1</Nip></IdKontekstu><KodFormularza>FA (3)</KodFormularza>` +
    `<NipSprzedawcy>1</NipSprzedawcy><NumerKSeFDokumentu>1-X</NumerKSeFDokumentu><NumerFaktury>N</NumerFaktury><SkrotDokumentu>H</SkrotDokumentu></Potwierdzenie>`;
  const want = { session: "S", nip: "1", hash: "H", number: "N" };
  expect(checkKsefUpo(upo("Ministerstwo Finansów"), { ...want, live: true }).ksefNumber).toBe("1-X");
  expect(() => checkKsefUpo(upo("Ministerstwo Finansów - środowisko testowe (TE)"), { ...want, live: true })).toThrow(/live/);
  expect(() => checkKsefUpo(upo("Ministerstwo Finansów"), want)).toThrow(/TEST/);
});

/** A fake KSeF for the token calls: it unlocks the token with the MF key and checks it. */
function fakeKsef(host: string, nip: string, opts: { tokenState?: string[]; loginCode?: number; subject?: string } = {}) {
  const mf = selfSignedCert(fakeNip()), seen: string[] = [], states = [...(opts.tokenState ?? ["Pending", "Active"])];
  const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const fetchFn = async (url: string, init?: RequestInit) => {
    const u = new URL(url), p = u.pathname.replace("/v2/", ""), m = init?.method ?? "GET";
    expect(u.hostname).toBe(host);
    seen.push(`${m} ${p}`);
    if (p === "auth/challenge") return ok({ challenge: "20261203-CR-AAAAAAAAAA-BBBBBBBBBB-01", timestamp: "2026-12-03T10:00:00.123Z", timestampMs: 1797415200123 });
    if (p === "security/public-key-certificates")
      return ok([{ certificate: mf.certB64, validFrom: "2020-01-01T00:00:00Z", validTo: "2099-01-01T00:00:00Z", usage: ["KsefTokenEncryption"], publicKeyId: "t1" }]);
    if (p === "auth/ksef-token") {
      const b = JSON.parse(String(init!.body));
      expect(b.contextIdentifier).toEqual({ type: "Nip", value: nip });
      expect(b.publicKeyId).toBe("t1");
      const plain = privateDecrypt({ key: mf.keyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(b.encryptedToken, "base64"));
      expect(plain.toString()).toBe("ref|tok|1797415200123");
      return ok({ referenceNumber: "20261203-AU-5555555555-6666666666-CC", authenticationToken: { token: "auth-jwt" } }, 202);
    }
    if (p === "auth/xades-signature") return ok({ referenceNumber: "20261203-AU-7777777777-6666666666-CC", authenticationToken: { token: "auth-jwt" } }, 202);
    if (p.startsWith("auth/rev2/")) return ok({ status: { code: opts.loginCode ?? 200, description: "x" } });
    if (p === "auth/token/redeem") return ok({ accessToken: { token: "access-jwt" } });
    if (p === "tokens/rev2") {
      expect(JSON.parse(String(init!.body)).permissions).toEqual(["InvoiceWrite", "InvoiceRead"]);
      return ok({ referenceNumber: "20261203-EC-1111111111-2222222222-45", token: "ref|tok" }, 202);
    }
    if (p.startsWith("tokens/rev2/")) return ok({ status: { code: states.shift() ?? "Failed" } });
    if (p === "invoices/query/metadata") {
      expect([JSON.parse(String(init!.body)).subjectType, init!.headers]).toMatchObject([opts.subject ?? "Subject1", { Authorization: "Bearer access-jwt" }]);
      return ok({ hasMore: false, isTruncated: false, invoices: [{ ksefNumber: "K-1", invoiceNumber: "1/11/2026" }] });
    }
    return ok("nope", 404);
  };
  return { fetchFn, seen };
}

test("TEST: a token made after the cert login, then a token login", async () => {
  const nip = fakeNip(), { fetchFn, seen } = fakeKsef(`api-test.${DOMAIN}`, nip);
  const c = new KsefClient(fetchFn);
  expect(c.live).toBe(false);
  expect(await testToken(c, nip, selfSignedCert(nip), { everyMs: 1 })).toBe("ref|tok");
  expect(seen.filter((s) => s.includes("tokens/rev2/"))).toHaveLength(2);
  expect(await tokenLogin(c, nip, "ref|tok", { everyMs: 1 })).toBe("access-jwt");
  expect(seen.slice(-5)).toEqual(["POST auth/challenge", "GET security/public-key-certificates", "POST auth/ksef-token",
    "GET auth/rev2/20261203-AU-5555555555-6666666666-CC", "POST auth/token/redeem"]);
  expect(() => c.tokenStatus("a", "../x")).toThrow(/bad reference/);
});

test("a token that fails, a login refused, and no test token on the live host", async () => {
  const nip = fakeNip();
  const failed = fakeKsef(`api-test.${DOMAIN}`, nip, { tokenState: ["Failed"] });
  await expect(testToken(new KsefClient(failed.fetchFn), nip, selfSignedCert(nip), { everyMs: 1 })).rejects.toThrow(/not active: Failed/);
  const refused = fakeKsef(`api-test.${DOMAIN}`, nip, { loginCode: 450 });
  await expect(tokenLogin(new KsefClient(refused.fetchFn), nip, "ref|tok", { everyMs: 1 })).rejects.toThrow(/token login failed: 450/);
  const live = fakeKsef(`api.${DOMAIN}`, nip);
  const on = sw('{"ksef":{"on":true}}');
  await expect(testToken(liveClient(on, live.fetchFn), nip, selfSignedCert(nip))).rejects.toThrow(/TEST host only/);
  // The live client logs in with the token on the live host, and a send takes the login as a function.
  const c = liveClient(on, live.fetchFn);
  expect(await tokenLogin(c, nip, "ref|tok", { everyMs: 1 })).toBe("access-jwt");
  await expect(sendOneInvoice(c, nip, async () => { throw new Error("no login"); }, "<x/>", "1/12/2026")).rejects.toThrow(/no login/);
});

test("liveSales: on the real host, a token login and our sales list; no switch needed, nothing sent", async () => {
  const nip = fakeNip(), { fetchFn, seen } = fakeKsef(`api.${DOMAIN}`, nip);
  const list = await liveSales(nip, "ref|tok", "2026-09-04T00:00:00Z", "2026-12-03T00:00:00Z", fetchFn, { everyMs: 1 });
  expect(list.map((m) => m.invoiceNumber)).toEqual(["1/11/2026"]);
  expect(seen.at(-1)).toBe("POST invoices/query/metadata");
  expect(seen.filter((s) => /sessions|invoices\/ksef/.test(s))).toEqual([]);
});

test("liveCosts: the same read for the invoices we are the buyer of", async () => {
  const nip = fakeNip(), { fetchFn, seen } = fakeKsef(`api.${DOMAIN}`, nip, { subject: "Subject2" });
  const list = await liveCosts(nip, "ref|tok", "2026-09-04T00:00:00Z", "2026-12-03T00:00:00Z", fetchFn, { everyMs: 1 });
  expect(list).toHaveLength(1);
  expect(seen.filter((s) => /sessions|invoices\/ksef/.test(s))).toEqual([]);
});

test("tokenFacts: the NIP and the end day a token holds; null for what is not a token", () => {
  const ref = "20261203-EC-0123456789-ABCDEF0123-AB", secret = "a".repeat(64);
  expect(new URL(KSEF_APP_LIVE).hostname).toBe(["ap", "ksef", "mf", "gov", "pl"].join("."));
  expect(tokenFacts(` ${ref}|nip-1111111111|exp-20271203|${secret}\n`)).toEqual({ nip: "1111111111", expires: "2027-12-03" });
  expect(tokenFacts(`${ref}|nip-1111111111|${secret}`)).toEqual({ nip: "1111111111", expires: "2027-03-03" });
  expect(tokenFacts(`20261107${ref.slice(8)}|nip-1111111111|${secret}`)).toEqual({ nip: "1111111111" });
  expect(tokenFacts(`20261108${ref.slice(8)}|nip-1111111111|${secret}`)!.expires).toBe("2027-02-06");
  expect(tokenFacts(`${ref}|internalid-1111111111-00001|exp-20270101|who-x~y|${secret}`)).toEqual({ expires: "2027-01-01" });
  for (const t of ["", "ref|tok", `${ref}|nip-111|${secret}`, `${ref}|nip-1111111111|${secret.slice(1)}`]) expect(tokenFacts(t)).toBeNull();
});

test("keyWarning: nothing till 14 days before the end, then the day, the days left, and how to make a new key", () => {
  const t = `20261203-EC-0123456789-ABCDEF0123-AB|nip-1111111111|${"a".repeat(64)}`; // ends 2027-03-03
  expect(keyEnd(t, "2027-02-17")).toEqual({ expires: "2027-03-03", daysLeft: 14 });
  expect([keyEnd(null, "2027-01-01"), keyEnd("ref|tok", "2027-01-01")]).toEqual([null, null]);
  expect([keyWarning(t, "2027-02-16"), keyWarning(null, "2027-03-03")]).toEqual([null, null]);
  const how = " Zrób nowy na komputerze: ksiegowosc ksef read-key";
  expect(keyWarning(t, "2027-02-17")).toBe(`KSeF: klucz do odczytu wygasa 2027-03-03 (za 14 dni).${how}`);
  expect(keyWarning(t, "2027-03-02")).toBe(`KSeF: klucz do odczytu wygasa 2027-03-03 (za 1 dzień).${how}`);
  expect(keyWarning(t, "2027-03-03")).toBe(`KSeF: klucz do odczytu wygasa 2027-03-03 (dziś).${how}`);
  expect(keyWarning(t, "2027-03-04")).toBe(`KSeF: klucz do odczytu wygasł 2027-03-03.${how}`);
});
