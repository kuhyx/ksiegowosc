// remanent-send.ts: the spis signed in mObywatel (or with podpis zaufany) to the accountant, once.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { type SendDeps, autoSend, sendSigned, spisSendRoute } from "./remanent-send";
import type { Mail } from "./smtp";

/* eslint-disable @typescript-eslint/no-explicit-any */

const SIGNED = "%PDF-1.7 /ByteRange [0 1 2 3] /Contents <ab>";
const data = async () => ({ snapshot: "s", books: { sales: [], buys: [] }, settings: {} as any,
  account: { firm: { company_name: "Jan & Co", first_name: "Jan", last_name: "Nowak", tax_id: "525-000-00-00" } } });

function deps(today: string, over: Partial<SendDeps> & { email?: string | null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "spis-send-")), config = join(root, "conf"), documents = join(root, "docs");
  mkdirSync(config);
  if (over.email !== null) writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: over.email ?? "k@example.com" }));
  const sent: Mail[] = [];
  const x: SendDeps = { load: data, today: () => today as any, config, documents, send: async (m) => void sent.push(m), ...over };
  const acc = () => JSON.parse(readFileSync(join(config, "accountant.json"), "utf8"));
  const sign = () => (mkdirSync(documents, { recursive: true }), writeFileSync(join(documents, "spis-z-natury-2026-12-31-podpisany.pdf"), SIGNED));
  return { x, root, config, documents, sent, acc, sign };
}

test("sendSigned: the signed spis goes once, with the PDF; not signed, no e-mail of the office or no Gmail says so and records nothing", async () => {
  const a = deps("2026-12-31");
  await expect(sendSigned(a.x, 2026)).rejects.toThrow("Spis nie jest jeszcze podpisany: „Podpisz w mObywatelu”.");
  a.sign();
  expect(await sendSigned(a.x, 2026)).toBe("Spis z natury 2026 podpisany i wysłany do k@example.com.");
  expect(a.sent).toEqual([{ to: "k@example.com", subject: "Re: Koniec roku 2026: spis z natury (Jan & Co, NIP 5250000000)",
    text: expect.stringContaining("w załączniku podpisany spis z natury na 31.12.2026"),
    attach: { name: "spis-z-natury-2026-12-31-podpisany.pdf", data: Buffer.from(SIGNED) } }]);
  expect(a.acc().spis).toEqual({ 2026: "2026-12-31" });
  expect(await sendSigned(a.x, 2026)).toBe("Spis z natury 2026 już wysłany 2026-12-31.");
  expect(a.sent.length).toBe(1);
  const none = deps("2026-12-31", { email: null });
  await expect(sendSigned(none.x, 2026)).rejects.toThrow("Brak e-maila biura: wpisz go w kroku „E-mail do biura rachunkowego”.");
  const off = deps("2026-12-31", { send: undefined });
  await expect(sendSigned(off.x, 2026)).rejects.toThrow("Wysyłka z Gmaila jest wyłączona.");
  expect(off.acc().spis).toBeUndefined();
});

test("sendSigned: the phone's upload, the PC's check and the app's key at the same time send one mail; a failed one can go again", async () => {
  let fail = true, open = () => {};
  const a = deps("2026-12-31", { send: async (m) => { await new Promise<void>((r) => { open = r; }); if (fail) throw new Error("535"); a.sent.push(m); } });
  a.sign();
  const three = [sendSigned(a.x, 2026), sendSigned(a.x, 2026), sendSigned(a.x, 2026)];
  await Bun.sleep(5);
  open();
  expect(await Promise.allSettled(three)).toEqual([0, 1, 2].map(() => ({ status: "rejected", reason: new Error("535") })));
  fail = false;
  const again = [sendSigned(a.x, 2026), sendSigned(a.x, 2026)];
  await Bun.sleep(5);
  open();
  expect(await Promise.all(again)).toEqual(["Spis z natury 2026 podpisany i wysłany do k@example.com.", "Spis z natury 2026 podpisany i wysłany do k@example.com."]);
  expect([a.sent.length, await sendSigned(a.x, 2026)]).toEqual([1, "Spis z natury 2026 już wysłany 2026-12-31."]);
});

test("autoSend: a spis signed with podpis zaufany in Downloads (or Z telefonu) is taken in and goes; nothing before 31 December, once sent, or with no Gmail", async () => {
  expect(await autoSend(deps("2026-12-30").x, 2026)).toBeNull();
  expect(await autoSend(deps("2026-12-31", { send: undefined }).x, 2026)).toBeNull();
  const a = deps("2026-12-31"), dl = join(a.root, "dl");
  expect(await autoSend(a.x, 2026, dl)).toBeNull(); // nothing signed yet
  mkdirSync(dl);
  writeFileSync(join(dl, "spis-z-natury-2026-12-31.pdf"), "%PDF-1.7 plain"); // the draft, not signed
  expect(await autoSend(a.x, 2026, dl)).toBeNull();
  expect(a.sent).toEqual([]);
  writeFileSync(join(dl, "spis-z-natury-2026-12-31 (podpisany).pdf"), SIGNED);
  mkdirSync(a.documents);
  expect(await autoSend(a.x, 2026, dl)).toBeNull();
  expect([a.sent.length, readFileSync(join(a.documents, "spis-z-natury-2026-12-31-podpisany.pdf"), "utf8")]).toEqual([1, SIGNED]);
  expect(await autoSend(a.x, 2026, dl)).toBeNull(); // sent: not again
  expect(a.sent.length).toBe(1);
  const phone = deps("2027-01-02");
  mkdirSync(join(phone.documents, "z-telefonu"), { recursive: true });
  writeFileSync(join(phone.documents, "z-telefonu", "spis-z-natury-2026-12-31_signed.pdf"), SIGNED);
  expect(await autoSend(phone.x, 2026)).toBeNull();
  expect(phone.sent.length).toBe(1);
  const bad = deps("2026-12-31", { send: async () => { throw new Error("Gmail nie przyjął (logowanie): 535"); } });
  bad.sign();
  expect(await autoSend(bad.x, 2026)).toBe("Spis z natury nie wysłany: Gmail nie przyjął (logowanie): 535");
});

test("POST /api/year-end/remanent/send: „Wyślij do biura” sends the signed spis, or says why not", async () => {
  const a = deps("2026-12-31"), h = new Hono();
  spisSendRoute(h, a.x);
  const send = async () => (await h.request("/api/year-end/remanent/send", { method: "POST" })).json();
  expect(await send()).toEqual({ error: "Spis nie jest jeszcze podpisany: „Podpisz w mObywatelu”." });
  a.sign();
  expect(await send()).toEqual({ said: "Spis z natury 2026 podpisany i wysłany do k@example.com." });
  expect(await send()).toEqual({ said: "Spis z natury 2026 już wysłany 2026-12-31." });
});
