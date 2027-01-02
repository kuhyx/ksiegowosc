// cli.ts: the usage, the provider commands, remind, wl, the real defaults (fixtures in cli-fixture.ts).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cliDefaults, type CliDeps } from "./cli-deps";
import { ProviderClient } from "./client";
import { readNote } from "./phone-note";
import { NIP, cli, fakeProvider, fx, nrb, put, settings, snap, useHome } from "./cli-fixture";

useHome();
test("no command or an unknown one: the usage, exit 2", async () => {
  for (const argv of [[], ["nope"]]) {
    const r = await cli(argv);
    expect(r.code).toBe(2);
    expect(r.err).toStartWith("usage: cli.ts scope-check | export [dir]");
  }
});

test("scope-check: exit 0 when only an unneeded scope is missing, 1 when a needed one is", async () => {
  const ok = await cli(["scope-check"], { client: fakeProvider((p) => (p === "/accounts" ? new Response("", { status: 403 }) : Response.json({ items: [] }))) });
  expect(ok.code).toBe(0);
  expect(ok.out).toContain("yes  read:sales\n");
  expect(ok.out).toContain("no   read:banks (not needed)");
  expect(ok.out).toEndWith("This tool only ever sends GET.");
  const bad = await cli(["scope-check"], { client: fakeProvider(() => new Response("", { status: 401 })) });
  expect(bad.code).toBe(1);
});

describe("export and archive", () => {
  test("export into a given folder, and by default into a new dated snapshot under the home", async () => {
    const other = mkdtempSync(join(tmpdir(), "cli-export-")), client = fakeProvider(() => Response.json({ items: [] }));
    try {
      const given = join(other, "x");
      const r = await cli(["export", given], { client });
      expect(r.out).toContain("invoices: 0");
      expect(r.out).toEndWith(`saved to ${given} (mode 700; client data, never commit it)`);
      const d = await cli(["export"], { home: other, client }, "2026-12-08T10:11:12Z");
      expect(d.out).toEndWith(`saved to ${join(other, ".local/share/ksiegowosc/provider/2026-12-08T10-11-12")} (mode 700; client data, never commit it)`);
      expect(statSync(join(other, ".local/share/ksiegowosc/provider/2026-12-08T10-11-12")).mode & 0o777).toBe(0o700);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  test("archive and archive-manual hand over to archive-cli.ts with the firm start and the fakes", async () => {
    const calls: any[] = [];
    const archive: CliDeps["archive"] = async (cmd, arg, _client, firmStart, deps) => void calls.push([cmd, arg, firmStart, deps!.home]);
    expect((await cli(["archive", "/tmp/nowhere"], { archive })).code).toBe(0);
    expect((await cli(["archive-manual"], { archive })).code).toBe(0);
    expect(calls).toEqual([["archive", "/tmp/nowhere", "2026-02-02", fx.home], ["archive-manual", undefined, "2026-02-02", fx.home]]);
  });
});


describe("remind", () => {
  test("the note names the step that the Tasks app has for today, and no other; what is no task stays", async () => {
    put(join(fx.home, ".local/share/ksiegowosc/bank"), "note.txt", "the bank link ends");
    const out = async (...keys: string[]) => (await cli(["remind"],
      { exportAll: async () => {}, client: fakeProvider(() => Response.json({})), tasks: () => (k) => keys.some((x) => (typeof k === "string" ? k === x : k.test(x))) }, "2027-01-03T09:00:00Z")).out;
    try {
      expect(await out("step Forma w 2027")).toContain("Forma w 2027");
      expect(await out("step Forma w 2027")).not.toContain("Spis z natury");
      expect(await out("step Spis z natury na 31 grudnia 2026")).toContain("Spis z natury 2026");
      const none = await out("step Konto");
      expect(none).not.toContain("Forma w 2027");
      expect(none).toContain("the bank link ends");
    } finally {
      rmSync(join(fx.home, ".local/share/ksiegowosc/bank"), { recursive: true, force: true });
    }
  });

  test("a fresh snapshot: no export; the note with the tools' notes goes to notify-send", async () => {
    put(join(fx.home, ".local/share/ksiegowosc/bank"), "note.txt", "the bank link ends");
    let exported = false;
    try {
      const notes: unknown[] = [];
      const note: CliDeps["note"] = (n, day) => (notes.push([n, day]), "phone: note kept");
      const r = await cli(["remind"], { which: (b) => `/usr/bin/${b}`, exportAll: async () => void (exported = true), note });
      expect(exported).toBe(false);
      expect(notes).toEqual([[{ title: "Księgowość: do zrobienia", body: expect.stringContaining("the bank link ends"), urgent: true }, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)]]);
      expect(r.out).toEndWith("phone: note kept");
      expect(r.out).toContain("the bank link ends");
      expect(r.spawned[0]!.slice(0, 4)).toEqual(["notify-send", "-u", "critical", "Księgowość: do zrobienia"]);
      expect(r.spawned[0]![4]).toEndWith("Run: ksiegowosc month");
    } finally {
      rmSync(join(fx.home, ".local/share/ksiegowosc/bank"), { recursive: true, force: true });
    }
  });

  test("an old snapshot: a fresh export first; the provider down is noted and the old one used; nothing due", async () => {
    const tried: string[] = [], h = mkdtempSync(join(tmpdir(), "cli-new-")), old = join(h, ".local/share/ksiegowosc/provider/2026-11-30T00-00-00");
    put(join(h, ".config/ksiegowosc"), "tax.json", { firmStart: "2026-12-01" });
    for (const n of ["jpk_files.json", "pit_rows.json", "zus_rows.json"]) put(old, n, []);
    const exportAll: CliDeps["exportAll"] = async (_c, out, log) => { log("the remind run keeps the export quiet"); tried.push(out); throw new Error("offline"); };
    const r = await cli(["remind", "0"], { home: h, exportAll, client: fakeProvider(() => Response.json({})) }, "2026-12-02T09:00:00Z");
    rmSync(h, { recursive: true, force: true });
    expect(tried).toEqual([join(h, ".local/share/ksiegowosc/provider/2026-12-02T09-00-00")]);
    expect(r.err).toBe("The provider not reachable (offline); the note uses the last snapshot");
    expect(r.out).toBe("nothing due in the next days");
    expect(r.spawned).toEqual([]);
  });

  test("export, and remind with an old snapshot: the cost numbers are read since the firm's start", async () => {
    const h = mkdtempSync(join(tmpdir(), "cli-costs-")), data = join(h, ".local/share/ksiegowosc/provider");
    put(join(h, ".config/ksiegowosc"), "tax.json", { firmStart: "2027-01-01" }); // ahead of now: no month to ask KSeF for
    writeFileSync(join(h, ".config/ksiegowosc/ksef-read-token"), `20261001-EC-0123456789-ABCDEF0123-AB|nip-1111111111|exp-20271210|${"a".repeat(64)}`);
    const exportAll: CliDeps["exportAll"] = async (_c, out) => { for (const n of ["jpk_files.json", "pit_rows.json", "zus_rows.json"]) put(out, n, []); };
    const over = { home: h, exportAll, client: fakeProvider(() => Response.json({})) };
    expect((await cli(["export"], over, "2026-12-01T09:00:00Z")).out).toStartWith("KSeF cost numbers: 0");
    expect((await cli(["remind", "0"], over, "2026-12-03T09:00:00Z")).out).toStartWith("KSeF cost numbers: 0");
    const kept = readdirSync(data).map((d) => readFileSync(join(data, d, "ksef-costs.json"), "utf8"));
    rmSync(h, { recursive: true, force: true });
    expect(kept).toEqual(["[]", "[]"]);
  });

  test("the KSeF read key ends within 14 days: the note says the day and how to make a new one", async () => {
    const h = mkdtempSync(join(tmpdir(), "cli-key-")), snap = join(h, ".local/share/ksiegowosc/provider/2026-12-02T08-00-00");
    put(join(h, ".config/ksiegowosc"), "tax.json", { firmStart: "2026-12-01" });
    for (const n of ["jpk_files.json", "pit_rows.json", "zus_rows.json"]) put(snap, n, []);
    writeFileSync(join(h, ".config/ksiegowosc/ksef-read-token"), `20261001-EC-0123456789-ABCDEF0123-AB|nip-1111111111|exp-20261210|${"a".repeat(64)}`);
    const r = await cli(["remind", "0"], { home: h, client: fakeProvider(() => Response.json({})) }, "2026-12-02T09:00:00Z");
    rmSync(h, { recursive: true, force: true });
    expect(r.out).toStartWith("KSeF: klucz do odczytu wygasa 2026-12-10 (za 8 dni). Zrób nowy na komputerze: ksiegowosc ksef read-key");
  });

  test("15 February: another payer's PIT-11 to fetch in the app, till tax.json holds it", async () => {
    const h = mkdtempSync(join(tmpdir(), "cli-pit11-")), snap = join(h, ".local/share/ksiegowosc/provider/2027-02-15T08-00-00");
    put(join(h, ".config/ksiegowosc"), "tax.json", { firmStart: "2026-12-01", pit11From: { 2026: "Firma X" } });
    for (const n of ["jpk_files.json", "pit_rows.json", "zus_rows.json"]) put(snap, n, []);
    const r = await cli(["remind", "0"], { home: h, client: fakeProvider(() => Response.json({})) }, "2027-02-15T09:00:00Z");
    rmSync(h, { recursive: true, force: true });
    expect(r.out).toContain("2027-03-01 PIT-11 za 2026 od Firma X: pobierz go w aplikacji");
  });

  test("no snapshot at all: export it, or say to", async () => {
    const empty = mkdtempSync(join(tmpdir(), "cli-empty-"));
    try {
      put(join(empty, ".config/ksiegowosc"), "tax.json", { firmStart: "2026-02-02" });
      for (const cmd of ["due", "pit36", "pit28", "pay", "dra", "check", "wl", "remind"]) {
        await expect(cli([cmd], { home: empty })).rejects.toThrow("no snapshot: run `cli.ts export` first");
      }
      expect((await cli(["korekta", "late-payment", "PIT-5", "2026-10", "2026-11-20", "1000"], { home: empty })).out).toContain("PIT-5");
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test("note-test: a test note for the phone, a new id each time (the time as its day)", async () => {
    const seen: unknown[] = [];
    const note: CliDeps["note"] = (n, day) => (seen.push([n.title, day]), "phone: note kept");
    expect((await cli(["note-test"], { note })).out).toBe("phone: note kept");
    expect(seen).toEqual([["Księgowość: test", expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/)]]);
  });

  test("remind-install: the units in ~/.config/systemd/user, then systemctl; its error when that fails", async () => {
    const r = await cli(["remind-install"], { repo: "/repo", execPath: "/bin/bun" });
    const dir = join(fx.home, ".config/systemd/user");
    expect(readdirSync(dir).sort()).toEqual(["ksiegowosc-remind.service", "ksiegowosc-remind.timer"]);
    expect(readFileSync(join(dir, "ksiegowosc-remind.service"), "utf8")).toContain("ExecStart=/bin/bun tools/provider-export/src/cli.ts remind");
    expect(r.spawned).toEqual([["systemctl", "--user", "daemon-reload"], ["systemctl", "--user", "enable", "--now", "ksiegowosc-remind.timer"]]);
    expect(r.out).toBe("daily reminder on (09:00, catches up after the PC was off)");
    const bad = await cli(["remind-install"], { spawn: () => ({ exitCode: 1, stderr: "no user bus" }) });
    expect(bad.out).toBe("no user bus");
  });
});

describe("wl", () => {
  const cost = (number: string, extra: object) => ({ number, issue_date: "2026-11-03", grossSum: 2_000_000, vendorTaxNo: NIP, ...extra });
  test("each cost over 15,000 zł: on the list or not, by hand without an account; a bad date is refused", async () => {
    put(snap(), "costs.json", [cost("F/1", { vendorAccount: nrb("100000000000000000000001") }), cost("F/2", { vendorAccount: nrb("100000000000000000000002") }), cost("F/3", {})]);
    const asked: string[] = [];
    const fetch: CliDeps["fetch"] = async (url) => {
      asked.push(url);
      return Response.json({ result: { accountAssigned: url.includes("0001?") ? "TAK" : "NIE", requestId: "r-1" } });
    };
    try {
      const r = await cli(["wl"], { fetch });
      expect(r.out.split("\n")).toEqual(expect.arrayContaining([
        "F/1 2026-11-03: on the list (request r-1)", "F/2 2026-11-03: NOT on the list: report ZAW-NR (request r-1)"]));
      await cli(["wl", "2026-12-01"], { fetch });
      expect(asked.at(-1)).toEndWith("?date=2026-12-01");
      await expect(cli(["wl", "1.12.2026"], { fetch })).rejects.toThrow("usage: cli.ts wl [YYYY-MM-DD]");
    } finally {
      put(snap(), "costs.json", []);
    }
    expect((await cli(["wl"])).out).toBe("no cost over 15,000 zł: the Biała lista check is not needed");
  });
});

test("the test fakes refuse the provider and the network, and find no programs", async () => {
  await expect(cli(["scope-check"])).rejects.toThrow("no provider in tests");
  put(snap(), "costs.json", [{ number: "F/9", issue_date: "2026-11-03", grossSum: 2_000_000, vendorTaxNo: NIP, vendorAccount: nrb("100000000000000000000009") }]);
  try {
    await expect(cli(["wl"])).rejects.toThrow("no network in tests");
  } finally {
    put(snap(), "costs.json", []);
  }
  expect((await cli(["remind", "60"])).spawned).toEqual([]);
});

test("the real defaults: the home's key file for the client, console, clock, PATH, a harmless process", async () => {
  const d = cliDefaults(fx.home), realLog = console.log, realErr = console.error, said: string[] = [];
  mkdirSync(join(fx.home, ".config/ksiegowosc"), { recursive: true }), writeFileSync(join(fx.home, ".config/ksiegowosc/provider-api-key"), "made-up-key\n");
  try {
    expect(d.client()).toBeInstanceOf(ProviderClient); // built, never called
    console.log = (s: string) => void said.push(`log ${s}`), console.error = (s: string) => void said.push(`err ${s}`);
    d.log("a"), d.err("b");
    expect(said).toEqual(["log a", "err b"]);
    expect(d.now()).toBeInstanceOf(Date);
    expect(d.which("no-such-program-ksiegowosc")).toBeNull();
    expect(d.spawn(["true"]).exitCode).toBe(0);
    expect(d.tasks()).toBeUndefined(); // no Tasks app in this home
    expect(existsSync(join(d.repo, "tools/provider-export/src/cli.ts"))).toBe(true);
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("stubbed")) as unknown as typeof fetch;
    try { expect((await d.fetch("https://wl-api.mf.gov.pl/x")).status).toBe(200); } finally { globalThis.fetch = realFetch; }
    // The phone note goes to the home's note.json, where the server reads it.
    expect(d.note({ title: "t", body: "b", urgent: false }, "2026-12-10")).toBe(`phone: note kept for the app (${join(fx.home, ".local/share/ksiegowosc/note.json")})`);
    expect(readNote(join(fx.home, ".local/share/ksiegowosc/note.json"))!.body).toBe("b");
    rmSync(join(fx.home, ".local/share/ksiegowosc/note.json"));
  } finally {
    console.log = realLog, console.error = realErr;
  }
});

