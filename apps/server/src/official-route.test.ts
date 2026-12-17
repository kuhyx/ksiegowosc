import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { GATE_STATUS, firmAccount, jpkRef, jpkRefs, jpkState, ksefCheck, officialIds, officialRoute } from "./official-route";

const A = "a".repeat(32), B = "b".repeat(32), C = "c".repeat(32);
const pdf = (ref: string, month: number) => `Identyfikator dokumentu:   ${ref}\nCzęść deklaracyjna: ${month}/2026\n`;
const res = (status: number, body: unknown) => ({ status, json: async () => body });

test("jpkRef: the MF UPO's number and period, from its PDF text or XML; nothing else counts", () => {
  expect(jpkRef(pdf(A, 7))).toEqual({ ref: A, period: "2026-07" });
  expect(jpkRef(`<NumerReferencyjny>${B}</NumerReferencyjny>`)).toEqual({ ref: B, period: null });
  expect(jpkRef(`a ZUS file ${A}`)).toBeNull();
  expect(jpkRef("Identyfikator dokumentu: none")).toBeNull();
});

test("jpkRefs: each UPO under the folder once, deep, the newest period first; unreadable files skipped", () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-off-"));
  mkdirSync(join(dir, "Urzędowe"));
  for (const [n, t] of <[string, string][]>[["Urzędowe/upo-1.pdf", pdf(A, 7)], ["Urzędowe/upo-2.pdf", pdf(B, 10)], ["copy.pdf", pdf(A, 7)], ["bad.pdf", "x"], ["upo.xml", `<NumerReferencyjny>${C}</NumerReferencyjny>`], ["note.txt", pdf(C, 1)]])
    writeFileSync(join(dir, n), t);
  const text = (f: string) => {
    if (f.endsWith("bad.pdf")) throw new Error("broken");
    return require("node:fs").readFileSync(f, "utf8") as string;
  };
  expect(jpkRefs(dir, text)).toEqual([{ ref: B, period: "2026-10" }, { ref: A, period: "2026-07" }, { ref: C, period: null }]);
  expect(jpkRefs(join(dir, "none"))).toEqual([]);
  expect(jpkRefs(join(dir, "Urzędowe"))).toEqual([]); // pdftotext: no real PDF there, so skipped
});

test("jpkState: one GET to the MF gate; 200 is taken; another code, a bad answer or no answer is not", async () => {
  const urls: string[] = [];
  const ok = await jpkState({ ref: A, period: "2026-07" }, async (u, i) => (urls.push(`${i?.method} ${u}`), res(200, { Code: 200, Description: "Wygenerowano UPO" })));
  expect(ok).toEqual({ ref: A, period: "2026-07", code: 200, description: "Wygenerowano UPO", ok: true });
  expect(urls).toEqual([`GET ${GATE_STATUS}${A}`]);
  expect(await jpkState({ ref: A, period: null }, async () => res(400, { Code: 300, Description: "Nieprawidłowy" }))).toMatchObject({ code: 300, ok: false });
  expect(await jpkState({ ref: A, period: null }, async () => res(502, {}))).toMatchObject({ code: null, description: "HTTP 502", ok: false });
  expect(await jpkState({ ref: A, period: null }, async () => { throw new Error("offline"); })).toMatchObject({ description: "Bramka MF nie odpowiada: offline", ok: false });
  expect(jpkState({ ref: "../x", period: null }, async () => res(200, {}))).rejects.toThrow("not a reference number");
});

test("firmAccount: the account on the newest invoice that has one", () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-snap-"));
  expect(firmAccount(dir)).toBeNull();
  writeFileSync(join(dir, "invoices.json"), JSON.stringify([{ invoice_date: "2026-10-01", bank_account: "11 1111" }, { invoice_date: "2026-11-01", bank_account: "PL22 2222" }, { invoice_date: "2026-12-01" }, {}]));
  expect(firmAccount(dir)).toBe("222222");
});

test("GET /api/official: the firm by NIP first (not listed: said, no account asked), then its account; each JPK's state; a failure is said, not thrown", async () => {
  const snap = mkdtempSync(join(tmpdir(), "ks-snap-")), manual = mkdtempSync(join(tmpdir(), "ks-man-"));
  writeFileSync(join(manual, "upo-1.pdf"), pdf(A, 7));
  const acct = "1".repeat(26);
  const app = new Hono();
  const urls: string[] = [];
  let wl = 200, subject: unknown = null;
  officialRoute(app, {
    load: async () => ({ snapshot: snap, account: { company_data: { tax_id: "1111111111" } }, settings: {} }),
    today: () => "2026-12-10" as any,
    manual, config: manual,
    text: (f) => require("node:fs").readFileSync(f, "utf8"),
    fetch: async (u) => (urls.push(u), u.startsWith(GATE_STATUS) ? res(200, { Code: 200, Description: "ok" })
      : u.includes("/search/") ? res(wl, { result: { subject, requestId: "s-1" } }) : res(wl, { result: { accountAssigned: "TAK", requestId: "r-1" } })),
  });
  let j = (await (await app.request("/api/official")).json()) as any;
  expect(j.whiteList).toEqual({ listed: false, requestId: "s-1", date: "2026-12-10" });
  expect(j.jpk).toEqual([{ ref: A, period: "2026-07", code: 200, description: "ok", ok: true }]);
  expect(urls.filter((u) => u.includes("wl-api"))).toEqual(["https://wl-api.mf.gov.pl/api/search/nip/1111111111?date=2026-12-10"]);
  subject = { statusVat: "Czynny" };
  j = await (await app.request("/api/official")).json();
  expect(j.whiteList).toEqual({ listed: true, statusVat: "Czynny", error: "Brak konta firmowego na fakturach." });
  writeFileSync(join(snap, "invoices.json"), JSON.stringify([{ invoice_date: "2026-11-01", bank_account: `PL${acct}` }]));
  j = await (await app.request("/api/official")).json();
  expect(j).toMatchObject({ today: "2026-12-10", whiteList: { listed: true, statusVat: "Czynny", onList: true, requestId: "r-1", date: "2026-12-10", account: "…1111" } });
  expect(urls.at(-2)).toBe(`https://wl-api.mf.gov.pl/api/check/nip/1111111111/bank-account/${acct}?date=2026-12-10`);
  wl = 500;
  j = await (await app.request("/api/official")).json();
  expect(j.whiteList).toEqual({ error: "Biała lista: HTTP 500" });
});

const meta = (ksefNumber: string, invoiceNumber: string) => ({ ksefNumber, invoiceNumber }) as any;

test("ksefCheck: off with no token; the read token, or the sending one only while on; the provider against KSeF over 90 days", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "ks-cfg-")), snap = mkdtempSync(join(tmpdir(), "ks-snap-"));
  const asked: string[] = [];
  const d = { load: null as any, today: null as any, manual: cfg, config: cfg, clock: () => Date.parse("2026-12-10T12:00:00Z"),
    sales: async (nip: string, token: string, from: string, to: string) => (asked.push(`${nip} ${token} ${from} ${to}`), [meta("K-1", "1/11/2026"), meta("K-9", "A/1")]) };
  const nip = () => "1111111111";
  expect(await ksefCheck(d, snap, nip, "2026-12-10" as any)).toEqual({ on: false });
  writeFileSync(join(cfg, "ksef-token"), "send|tok\n");
  expect(await ksefCheck(d, snap, nip, "2026-12-10" as any)).toEqual({ on: false }); // the switch is off
  writeFileSync(join(cfg, "live.json"), JSON.stringify({ ksef: { on: true } }));
  writeFileSync(join(snap, "invoices.json"), JSON.stringify([
    { number: "1/11/2026", invoice_date: "2026-11-30", ksef_number: "K-1" }, { number: "2/12/2026", invoice_date: "2026-12-05", ksef_number: null },
    { number: "1/08/2026", invoice_date: "2026-08-31" }]));
  expect(await ksefCheck(d, snap, nip, "2026-12-10" as any)).toEqual({ on: true, from: "2026-09-12", found: 2, missing: ["2/12/2026"], extra: ["A/1"] });
  expect(asked.at(-1)).toBe("1111111111 send|tok 2026-09-12T00:00:00Z 2026-12-10T12:00:00.000Z");
  writeFileSync(join(cfg, "ksef-read-token"), "read|tok\n");
  await ksefCheck(d, snap, nip, "2026-12-10" as any);
  expect(asked.at(-1)).toContain(" read|tok ");
  const bad = { ...d, sales: async () => { throw new Error("401"); } };
  expect(await ksefCheck(bad, snap, nip, "2026-12-10" as any)).toEqual({ on: true, error: "401" });
  const ending = `20261210-EC-0123456789-ABCDEF0123-AB|nip-1111111111|exp-20271210|${"a".repeat(64)}`;
  writeFileSync(join(cfg, "ksef-read-token"), `${ending}\n`);
  expect(await ksefCheck(d, snap, nip, "2026-12-10" as any)).toMatchObject({ on: true, expires: "2027-12-10", found: 2 });
  expect(await ksefCheck(bad, snap, nip, "2026-12-10" as any)).toEqual({ on: true, expires: "2027-12-10", error: "401" });
});

test("GET /api/official keeps the KSeF answer 10 minutes, and asks again after an error or a new token", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "ks-cfg-")), snap = mkdtempSync(join(tmpdir(), "ks-snap-"));
  writeFileSync(join(cfg, "ksef-read-token"), "t");
  let now = 0, calls = 0, fail = true;
  const app = new Hono();
  officialRoute(app, {
    load: async () => ({ snapshot: snap, account: { company_data: { tax_id: "1111111111" } }, settings: {} }),
    today: () => "2026-12-10" as any, manual: cfg, config: cfg, clock: () => now,
    fetch: async () => res(200, { result: { subject: null } }),
    sales: async () => { calls++; if (fail) throw new Error("down"); return []; },
  });
  const ksef = async () => ((await (await app.request("/api/official")).json()) as any).ksef;
  expect(await ksef()).toEqual({ on: true, error: "down" });
  fail = false;
  expect((await ksef()).found).toBe(0);
  now = 599e3;
  await ksef();
  expect(calls).toBe(2);
  now = 601e3;
  await ksef();
  expect(calls).toBe(3);
  // A new token, or none, is asked about at once.
  writeFileSync(join(cfg, "ksef-read-token"), "t2");
  await ksef();
  expect(calls).toBe(4);
  rmSync(join(cfg, "ksef-read-token"));
  expect(await ksef()).toEqual({ on: false });
  writeFileSync(join(cfg, "ksef-read-token"), "t3");
  expect((await ksef()).on).toBe(true);
  expect(calls).toBe(5);
});

test("officialIds: the NIP, the PESEL only when tax.json gives a sound one, the JPK numbers newest first", () => {
  const firm = { company_data: { tax_id: "123-456-32-18", owner_name: "Jan", owner_surname: "Test", pesel: "440514*****" } };
  const refs = [{ ref: B, period: "2026-10" }, { ref: A, period: "2026-07" }];
  expect(officialIds([firm], { pesel: "44051401359" }, refs)).toEqual({ nip: "1234563218", pesel: "44051401359", jpk: [B, A] });
  expect(officialIds(firm, {}, [])).toEqual({ nip: "1234563218", jpk: [] });
  expect(officialIds(firm, { pesel: "90010100000" }, [])).toEqual({ nip: "1234563218", jpk: [] });
  expect(officialIds(undefined, {}, [])).toEqual({ nip: "", jpk: [] });
});

test("GET /api/official/ids: our ids for the official pages' forms, never cached", async () => {
  const manual = mkdtempSync(join(tmpdir(), "ks-man-"));
  writeFileSync(join(manual, "upo-1.pdf"), pdf(A, 7));
  const app = new Hono();
  officialRoute(app, {
    load: async () => ({ snapshot: manual, account: { company_data: { tax_id: "1111111111" } }, settings: {} }),
    today: () => "2026-12-10" as any, manual, config: manual, text: (f) => require("node:fs").readFileSync(f, "utf8"),
  });
  const r = await app.request("/api/official/ids");
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.json()).toEqual({ nip: "1111111111", jpk: [A] });
});
