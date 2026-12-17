import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clientNote, newestInvoice, run, switchSteps } from "./switch-cli";
import { fakeIo } from "./fake-io";

test("bank switch: the first open step leads; the note names the IBAN in groups and the bank", () => {
  expect(switchSteps({}).map((s) => s.done)).toEqual([false, false, false, false, false]);
  const s = switchSteps({ account: "61109010140000071219812874", bankName: "mBank S.A.", onWhiteList: true });
  expect(s.map((x) => x.done)).toEqual([true, true, false, false, false]);
  expect(s[3]!.todo).toContain("bank unlink mBank");
  const n = clientNote("61109010140000071219812874", "mBank S.A.", "Firma");
  expect(n).toContain("IBAN: PL61 1090 1014 0000 0712 1981 2874");
  expect(n).toContain("BREXPLPWXXX");
});

test("bank switch: the last step reads the account on the newest provider invoice", () => {
  const dir = mkdtempSync(join(tmpdir(), "switch-"));
  const acc = "61109010140000071219812874";
  writeFileSync(join(dir, "invoices-full.json"), JSON.stringify([
    { number: "1/10/2026", invoice_date: "2026-10-31", bank_account: `PL${acc}` },
    { number: "1/11/2026", invoice_date: "2026-11-30", bank_account: "PL49 0000 0000 0000 0000 0000 0000", bank_name: "Provider usługi bankowe od UniCredit",
      payment_date: "2026-12-14", payment_method: "transfer" }]));
  const old = { account: "49000000000000000000000000", bank: "Provider usługi bankowe od UniCredit", term: 14, method: "transfer" };
  expect(newestInvoice(acc, dir)).toEqual({ number: "1/11/2026", named: false, ...old });
  expect(newestInvoice("49000000000000000000000000", dir)).toEqual({ number: "1/11/2026", named: true, ...old });
  writeFileSync(join(dir, "invoices-full.json"), JSON.stringify([{ number: "2/11/2026", invoice_date: "2026-11-30" }]));
  expect(newestInvoice(acc, dir)).toEqual({ number: "2/11/2026", named: false });
  expect(newestInvoice(acc, join(dir, "none"))).toBeUndefined();
  const s = switchSteps({ account: acc, onWhiteList: true, clientTold: "x", linked: true, lastInvoice: { number: "1/12/2026", named: true } });
  expect(s.every((x) => x.done)).toBe(true);
  expect(s[4]!.what).toContain("1/12/2026");
  rmSync(dir, { recursive: true, force: true });
});

// Made up: a checksum-valid NIP and two valid account numbers (mBank's code 1140, an unknown code 9999).
const NIP = "1234563218", MB = "73114020040000300201350000", XX = "47999900000000000000000000";
const COMPANY = ".config/ksiegowosc/company.json";
const wl = (v: string) => (async (url: string) => (expect(url).toStartWith("https://wl-api.mf.gov.pl/"), Response.json({ result: { accountAssigned: v } }))) as never;

test("bank switch run: no account yet opens the bank's page; a new number is kept and the white list asked", async () => {
  const x = fakeIo({ fetch: wl("NIE") });
  x.put(COMPANY, { name: "Firma", nip: NIP });
  x.put(".local/share/ksiegowosc/bank/.keep", "");
  expect(await run([], x.io)).toBe(0);
  expect(x.out[0]).toBe("NO  1. an account of your own for the firm");
  expect(x.spawned[0]![1]).toContain("mbank.pl/firmy");
  expect(await run([`PL${MB.slice(0, 10)} ${MB.slice(10)}`], x.io)).toBe(0);
  expect(x.get(COMPANY)).toMatchObject({ bankAccount: MB, bankName: "mBank S.A." });
  expect(x.spawned[1]![1]).toContain("biznes.gov.pl");
  await expect(run([XX], x.io)).rejects.toThrow("unknown bank code");
  await expect(run([MB.replace("73", "74")], x.io)).rejects.toThrow("fails the IBAN check");
  expect(await run([XX, "Bank X"], x.io)).toBe(0);
  expect(x.get(COMPANY).bankName).toBe("Bank X");
  x.done();
});

test("bank switch run: told; the note goes to the clipboard; the white list unreachable; all done", async () => {
  const x = fakeIo({ fetch: wl("TAK") });
  x.put(COMPANY, { name: "Firma", nip: NIP, bankAccount: MB, bankName: "mBank S.A." });
  x.put(".local/share/ksiegowosc/bank/new-account-note.txt", "note");
  expect(await run([], x.io)).toBe(0);
  expect(x.spawned).toEqual([]); // no xclip: the note stays in its file
  x.io.which = () => "/usr/bin/xclip";
  expect(await run([], x.io)).toBe(0);
  expect(x.spawned).toEqual([["xclip", "-selection", "clipboard"]]);
  expect(await run(["told"], x.io)).toBe(0);
  expect(x.get(COMPANY).clientToldNewAccount).toBe("2026-12-09");
  x.put(".config/ksiegowosc/enablebanking.json", { iban: MB });
  x.put(".local/share/ksiegowosc/provider/2026-12-09/invoices-full.json", [{ number: "1/12/2026", invoice_date: "2026-12-01", bank_account: MB }]);
  x.out.length = 0;
  expect(await run([], x.io)).toBe(0);
  expect(x.out.at(-1)).toStartWith("\nAll done");
  x.io.fetch = (async () => { throw new Error("offline"); }) as never;
  expect(await run([], x.io)).toBe(0);
  expect(x.out).toContain("white list not reachable (offline)");
  x.done();
});
