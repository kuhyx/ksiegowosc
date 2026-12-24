// cli-books.ts through cli.ts: the commands that read the snapshot (fixtures in cli-fixture.ts).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cliDefaults, type CliDeps } from "./cli-deps";
import { ProviderClient } from "./client";
import { NIP, cli, fakeProvider, fx, nrb, put, settings, snap, useHome } from "./cli-fixture";

useHome();
describe("from the snapshot", () => {
  test("due: the open rows, DIFF, no backup, no test month; the ZUS forms check once a scheme changed", async () => {
    const r = await cli(["due"]);
    expect(r.code).toBe(0);
    expect(r.out).toStartWith(`today 2026-12-07; books from ${snap()}\n`);
    expect(r.out).toContain("DIFF: our sum differs from the provider's; check before paying.");
    expect(r.out).toContain("ZWUA/ZUA sent? (indirect; eZUS has no API)\nWARN The provider has no ZUS for 2026-09");
    const before = await cli(["due"], {}, "2026-08-10T09:00:00Z");
    expect(before.out).not.toContain("ZWUA/ZUA sent?");
    expect(r.out).toContain("WARN backup: none yet (docs/backup.md)");
    expect(r.out).toContain("WARN test month: no passing run for 2026-11 yet");
  });

  test("due: an old backup is named, a fresh one and a passing test month are quiet", async () => {
    const bk = join(fx.home, "data/ksiegowosc-backups"), tm = join(fx.home, ".local/share/ksiegowosc/test-month/2026-11");
    mkdirSync(bk, { recursive: true }), writeFileSync(join(bk, "20261201T000000Z.tar.zst.age"), ""), writeFileSync(join(bk, "notes.txt"), "");
    put(join(tm, "run-1"), "report.json", { ok: false }), mkdirSync(join(tm, "run-2"));
    try {
      const old = await cli(["due", "30"]);
      expect(old.out).toContain("WARN backup: the newest is 6 days old");
      expect(old.out).toContain("WARN test month");
      writeFileSync(join(bk, "20261207T000000Z.tar.zst.age"), ""), put(join(tm, "run-3"), "report.json", { ok: true });
      const fresh = await cli(["due"]);
      expect(fresh.out).not.toContain("WARN backup");
      expect(fresh.out).not.toContain("WARN test month");
    } finally {
      rmSync(join(fx.home, "data"), { recursive: true, force: true }), rmSync(join(fx.home, ".local/share/ksiegowosc/test-month"), { recursive: true, force: true });
    }
  });

  test("pit36: the year before by default, this year in December; jobs and IKZE lines", async () => {
    const dec = await cli(["pit36"]);
    expect(dec.out).toStartWith("PIT-36 for 2026: books to 2026-11, 1 month(s) guessed as a repeat of it");
    expect(dec.out).toContain("No PIT-11 sums yet for 2026");
    expect(dec.out).toContain("With the full IKZE cap of");
    expect(dec.out).toMatch(/(to pay|refund) {5}/);
    settings({ ikze: { 2026: "1000.00" }, jobs: { 2026: [{ payer: "X", pay: "90000.00", costs: "250.00", advance: "100" }] } });
    const r = await cli(["pit36", "2026"], {}, "2027-03-01T09:00:00Z");
    expect(r.out).toContain("IKZE       ");
    expect(r.out).toContain("(PIT-5 of the firm + PIT-11)");
    expect(r.out).toContain("to pay");
    expect((await cli(["pit36"], {}, "2027-03-01T09:00:00Z")).out).toStartWith("PIT-36 for 2026");
    // With contract.json, December's revenue is its rate.
    const contract = join(fx.home, ".config/ksiegowosc/contract.json");
    writeFileSync(contract, JSON.stringify({ client: "Example Client Ltd", rates: [{ from: "2026-09", net: "12000", source: "contract" }] }));
    try {
      expect((await cli(["pit36"])).out).toStartWith("PIT-36 for 2026: books to 2026-11, 1 month(s) guessed as a repeat of it; "
        + "revenue of 2026-12 at the contract's 12000.00 zł (contract)");
    } finally {
      rmSync(contract);
    }
  });

  test("pit28 and pit36l: the dry run of the year's form", async () => {
    settings({ form: { 2027: "ryczalt12" } });
    expect((await cli(["pit28", "2027"])).out).toContain("2027");
    settings({ form: { 2026: "liniowy" } });
    expect((await cli(["pit36l"])).out).toContain("2026");
  });

  test("pay: the transfers, a ZUS account that differs from the provider's, DIFF; nothing to pay when nothing is open", async () => {
    const r = await cli(["pay"]);
    expect(r.out).toStartWith("WARNING: tax.json zusAccount differs from the provider's\ntoday 2026-12-07; transfers for the open dues");
    expect(r.out).toContain("DIFF: a sum differs from the provider's");
    const none = await cli(["pay", "-30"], {}, "2026-06-05T09:00:00Z");
    expect(none.out).toContain("nothing to pay");
  });

  test("zus-forms and forms (no contract.json, then one)", async () => {
    expect((await cli(["zus-forms"])).code).toBe(0);
    const contract = join(fx.home, ".config/ksiegowosc/contract.json");
    expect((await cli(["forms"])).out).toBe(`no ${contract}: see docs/contract.md`);
    writeFileSync(contract, JSON.stringify({ client: "Example Client Ltd", rates: [{ from: "2026-02", net: "10000", source: "contract" }] }));
    try {
      expect((await cli(["forms", "2027", "1000"])).out).toStartWith("2027 at the contract's rates");
    } finally {
      rmSync(contract);
    }
  });

  test("dra: last month by default, saved private; the provider's row compared; the accountant's note", async () => {
    const r = await cli(["dra"]);
    const file = join(fx.home, ".local/share/ksiegowosc/dra/2026-11.xml");
    expect(r.out).toStartWith(`DRA for 2026-11 (books from ${snap()})`);
    expect(r.out).toContain("DIFF: check before sending");
    const pdf = file.replace(/xml$/, "pdf");
    expect(r.out).toContain(`saved to ${file}\nprinted to ${pdf} (our print to check; eZUS gives the proof)\nImport it in eZUS`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(pdf).mode & 0o777).toBe(0o600);
    const html: string[] = [];
    const noChromium = await cli(["dra"], { pdf: (h) => { html.push(h); throw new Error("chromium is missing"); } });
    expect(noChromium.out).toContain("no PDF print: chromium is missing\nImport it in eZUS");
    expect(html[0]).toContain("Identyfikator deklaracji: 01 11-2026");
    settings({ draFiledBy: "accountant" });
    const o = await cli(["dra", "2026-10"]);
    expect(o.out).toContain("provider   no row for this month");
    expect(o.out).toContain("Your accountant sends the DRA");
  });

  test("check: the month report, confirmed with ok; the contract's invoice alerts", async () => {
    const contract = join(fx.home, ".config/ksiegowosc/contract.json");
    writeFileSync(contract, JSON.stringify({ client: "Example Client Ltd", rates: [{ from: "2026-02", net: "10000", source: "contract" }] }));
    try {
      const r = await cli(["check"]);
      expect(r.out).toStartWith("month 2026-11");
      expect(r.out).toContain("INVOICE 2026-11: no invoice yet");
      const ok = await cli(["check", "2026-10", "ok"]);
      expect(ok.out).toContain("confirmed on 2026-12-07");
      expect(JSON.parse(readFileSync(join(fx.home, ".config/ksiegowosc/checklist.json"), "utf8"))).toEqual({ "2026-10": "2026-12-07" });
    } finally {
      rmSync(contract);
    }
  });

  test("odsetki and korekta: the plan, and a czynny żal draft saved private", async () => {
    expect((await cli(["odsetki", "10000", "2026-10-26", "2026-11-26"])).out).toStartWith("interest on 10000.00 zł, 31 days late");
    const r = await cli(["korekta", "late-payment", "PIT-5", "2026-10", "2026-11-20", "1000", "2026-12-07", "draft"]);
    const file = join(fx.home, ".local/share/ksiegowosc/korekty/2026-12-07-czynny-zal-PIT-5-2026-10.txt");
    expect(r.out).toEndWith(`saved to ${file}`);
    expect(readFileSync(file, "utf8")).toContain("Jan Testowy");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect((await cli(["korekta", "wrong-return", "JPK_V7M", "2026-10", "2026-11-25", "100"])).out).not.toContain("saved to");
  });
});
