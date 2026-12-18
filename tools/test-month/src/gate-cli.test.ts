// gate-cli on a made-up snapshot in a temp dir: the month checks, the notes it reads, confirm.
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildFa3 } from "@ksiegowosc/xml";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { type Deps, run } from "./gate-cli";
import { ACCOUNT, COMPANY, invoice, snapshotIn } from "./test-fixture";

const deps = (root: string, logs: string[]): Deps => ({
  today: "2026-12-09", log: (m) => logs.push(m), snapshots: join(root, "snapshots"), settings: join(root, "config", "tax.json"),
  share: join(root, "share"), confirms: join(root, "config", "gate.json"), restoreLog: join(root, "share", "restore-test.json"),
  company: join(root, "config", "company.json"),
});

test("confirm notes the day; anything else is refused", async () => {
  const { root } = snapshotIn(), logs: string[] = [];
  try {
    const d = deps(root, logs);
    expect(await run(["confirm", "pit36"], d)).toBe(0);
    expect(await run(["confirm", "bank"], d)).toBe(0);
    expect(JSON.parse(readFileSync(d.confirms!, "utf8"))).toEqual({ pit36: "2026-12-09", bank: "2026-12-09" });
    expect(logs).toEqual(["noted: pit36 on 2026-12-09", "noted: bank on 2026-12-09"]);
    await expect(run(["confirm", "x"], d)).rejects.toThrow(/confirm pit36/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the gate: months vs the provider, our FA(3) vs the provider's copy, DRA, test runs, restore, bank", async () => {
  const { root, dir } = snapshotIn(), logs: string[] = [];
  try {
    const d = deps(root, logs);
    // No company.json: FA(3) can not be built; the bank comes from the newest invoice (the provider's own).
    expect(await run([], d)).toBe(0);
    let out = logs.join("\n");
    expect(out).toContain("2026-10: DIFF");
    expect(out).toContain("FA(3) 2026-10: ours no company.json");
    expect(out).toContain("the invoices name Provider usługi bankowe");
    expect(out).toContain("The gate is closed");

    writeFileSync(d.company!, JSON.stringify({ ...COMPANY, bankName: "mBank S.A." }));
    const at = "2026-11-28T10:00:00Z", i = invoice(1, "10");
    // Their SystemInfo is their program's name, which the repo does not know: still the same XML.
    writeFileSync(join(dir, "ksef-xml", "1_10_2026.xml"),
      buildFa3({ ...fa3FromProvider(i, { ...COMPANY, bankName: "mBank S.A." } as never, at), systemInfo: "SomeVendor" }));
    mkdirSync(join(d.share!, "test-month", "2026-11", "2026-12-07T10-00-00"), { recursive: true });
    mkdirSync(join(d.share!, "test-month", "2026-11", "2026-12-06T10-00-00"));
    writeFileSync(join(d.share!, "test-month", "2026-11", "2026-12-07T10-00-00", "report.json"), JSON.stringify({ ok: true }));
    writeFileSync(d.restoreLog!, JSON.stringify({ when: "2026-12-01", files: 9, missing: 0 }));
    // The provider masks the PESEL: the DRA waits for you.
    writeFileSync(join(dir, "account.json"), JSON.stringify([{ company_data: { ...ACCOUNT[0]!.company_data, pesel: "181111*****" } }]));
    logs.length = 0;
    expect(await run([], d)).toBe(0);
    out = logs.join("\n");
    expect(out).toContain("FA(3) 1/10/2026: ours same XML");
    expect(out).toContain("FA(3) 1/11/2026: ours built, provider not in the provider");
    expect(out).toContain("waiting for you: add \"pesel\"");
    expect(out).toContain("2026-11 ran OK on 2026-12-07");
    expect(out).toContain("the invoices name mBank S.A.");

    writeFileSync(join(dir, "account.json"), JSON.stringify([{ company_data: { pesel: "18111193241" } }]));
    logs.length = 0;
    await run([], d);
    expect(logs.join("\n")).toContain("DRA 2026-10: ours cannot build: account.json lacks the NIP");

    rmSync(join(root, "snapshots"), { recursive: true });
    await expect(run([], d)).rejects.toThrow(/no snapshot/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
