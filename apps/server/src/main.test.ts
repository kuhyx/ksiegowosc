// The server's entry: every path under a temp HOME, fake agents, fake gate, and no port left open.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { HOST, type MainDeps, serverParts, start } from "./main";

const home = mkdtempSync(join(tmpdir(), "ks-main-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const put = (rel: string, v: unknown) => {
  mkdirSync(join(home, rel, ".."), { recursive: true });
  writeFileSync(join(home, rel), typeof v === "string" ? v : JSON.stringify(v));
};
const answer = { answer: "a", tools: [], model: "m" };

test("passkey config: under HOME by default, env overrides it", () => {
  const a = serverParts({ env: {}, home }).auth;
  expect(a.file).toBe(join(home, ".config/ksiegowosc/passkeys.json"));
  expect(a.publicHost).toBe("books.example.com");
  expect(a.localOrigins).toEqual(["http://localhost:8787"]);
  expect(a.android!.packages).toEqual(["com.kuhy.ksiegowosc_app", "com.kuhy.personal_finance"]);
  expect(a.android!.certSha256).toHaveLength(1);
  const b = serverParts({ env: { KSIEGOWOSC_PASSKEYS: "/x/p.json", KSIEGOWOSC_PUBLIC_HOST: "", PORT: "9999", KSIEGOWOSC_APP_CERT: "AA:BB,CC:DD" }, home }).auth;
  expect(b).toMatchObject({ file: "/x/p.json", publicHost: "", localOrigins: ["http://localhost:9999"] });
  expect(b.android!.certSha256).toEqual(["AA:BB", "CC:DD"]);
});

test("the app's paths all sit under HOME", () => {
  const o = serverParts({ env: {}, home }).opts;
  expect(o.checklist).toBe(join(home, ".config/ksiegowosc/checklist.json"));
  expect(o.backups).toBe(join(home, "data/ksiegowosc-backups"));
  expect(o.notes).toEqual({ note: join(home, ".local/share/ksiegowosc/note.json"), phones: join(home, ".local/share/ksiegowosc/phones.json") });
  expect(o.bank).toBe(join(home, ".local/share/ksiegowosc/bank"));
  expect(o.files!.shown[o.files!.upload]!.dir).toBe(join(home, ".local/share/ksiegowosc/documents/z-telefonu"));
  const shown = o.files!.shown;
  expect(Object.keys(shown)).toEqual(["firma", "faktury", "koszty", "ksef", "kpir", "zus", "bank", "dra", "upo", "wystawione", "ksefupo", "jpk", "telefon"]);
  expect(shown.wystawione!.print).toBe(shown.ksefupo!.print!);
  expect(o.invoices).toEqual({ config: join(home, ".config/ksiegowosc"), share: join(home, ".local/share/ksiegowosc"), printer: expect.any(Object) });
  expect(o.files!.warm).toBe(true); // the first pages are drawn at start
  expect(o.files!.pdf).toBeFunction();
  expect(shown.upo!.print!("<NumerReferencyjny>r1</NumerReferencyjny>")).toContain("r1");
  expect(shown.ksefupo!.print!("<NumerFaktury>9/12</NumerFaktury>")).toContain("9/12");
  for (const d of Object.values(shown)) expect(d.dir).toStartWith(join(home, ".local/share/ksiegowosc/"));
  expect(shown.koszty).toMatchObject({ newest: "costs", deep: true, only: [".pdf"] }); // the archive's newest run
  expect(shown.jpk!.deep).toBeUndefined(); // the .sim test upload beside the JPK stays out
  expect(o.web).toEndWith("apps/app/build/web");
});

test("the phone's bank link reads the bank tool's files under the same HOME (none here: not ready)", async () => {
  const r = serverParts({ env: {}, home }).opts.relink!;
  expect(r.state()).toEqual({ bank: null, linked: false, until: null, daysLeft: null, note: null, ready: false });
  await expect(r.start()).rejects.toThrow("once on the PC first");
  expect((await r.finish("c")).ok).toBe(false);
});

test("the Revolut link reads the bank tool's files under the same HOME (none here: a token is made, the start and the finish say no app)", async () => {
  const r = serverParts({ env: {}, home }).opts.sides![0]!;
  expect(r.token()).toMatch(/^[0-9a-f]{48}$/);
  expect(r.token()).toBe(r.token());
  await expect(r.start()).rejects.toThrow("no Enable Banking app and key yet");
  expect((await r.finish("c")).ok).toBe(false);
});

test("a PIT-11 in HOME's Downloads lands in its tax.json; the year-end list and the bank switch use the same HOME", async () => {
  const h = mkdtempSync(join(tmpdir(), "ks-main-pit11-"));
  mkdirSync(join(h, "Downloads"));
  mkdirSync(join(h, ".config/ksiegowosc"), { recursive: true });
  mkdirSync(join(h, ".local/share/ksiegowosc"), { recursive: true });
  writeFileSync(join(h, "Downloads", "pit11.xml"), '<D kodSystemowy="PIT-11 (29)"><Rok>2026</Rok><Podmiot1><NIP>5250000000</NIP></Podmiot1><P_58>10.00</P_58></D>');
  const o = serverParts({ env: {}, home: h }).opts;
  o.pit11!();
  expect(JSON.parse(readFileSync(join(h, ".config/ksiegowosc/tax.json"), "utf8")).jobs["2026"][0].pay).toBe("10.00");
  expect(o.yearEnd!.documents).toBe(join(h, ".local/share/ksiegowosc/documents"));
  writeFileSync(join(h, ".local/share/ksiegowosc/ceidg-public.json"), '{"at":"2026-12-05","ade":"AE:PL-1"}'); // today's: no new ask
  expect(o.yearEnd!.publicAde!("5250000000", "2026-12-05" as never)).toEqual({ at: "2026-12-05", ade: "AE:PL-1" });
  writeFileSync(join(h, ".local/share/ksiegowosc/ade-mail.json"), '{"at":"2026-12-05","ade":"AE:PL-7"}'); // today's: Gmail not asked
  expect(o.yearEnd!.mailAde!("2026-12-05" as never, "2026-01-20")).toEqual({ at: "2026-12-05", ade: "AE:PL-7" });
  expect(o.yearEnd!.sentMail!(2026)).toBeUndefined(); // no accountant.json: nothing to look for
  expect(o.yearEnd!.adeBox!()).toBeNull();
  expect(o.yearEnd!.adeCheck!.state()).toBeNull();
  // The signed spis goes from your Gmail (no account here).
  await expect(o.yearEnd!.send!({ to: "k@x", subject: "s", text: "t" })).rejects.toThrow("ENOENT");
  await expect(o.formWatch!.send({ to: "k@x", subject: "s", text: "t" })).rejects.toThrow("ENOENT");
  const noBrowser = serverParts({ env: {}, home: h, chromium: join(h, "no-chromium") }).opts.yearEnd!.adeCheck!;
  noBrowser.start("AE:PL-1");
  await Bun.sleep(20);
  expect(noBrowser.state()!.state).toBe("error");
  expect(o.bankSwitch!.io().home).toBe(h);
  expect(o.guides!.dir).toBe(join(h, ".local/share/ksiegowosc/guides"));
});

test("today is a Warsaw date; load wants a snapshot, then reads the newest one", async () => {
  const gates: unknown[] = [];
  const gateData = (async (dir: string, s: { firmStart: string }, today: string) => {
    gates.push([dir, s.firmStart, today]);
    return { months: [], points: [] };
  }) as unknown as MainDeps["gateData"];
  const { src, opts } = serverParts({ env: {}, home, gateData });
  expect(src.today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(src.load()).rejects.toThrow("no snapshot");
  const snap = ".local/share/ksiegowosc/provider/2026-12-08T10-00-00";
  put(".local/share/ksiegowosc/provider/2026-12-01T10-00-00/x", "old");
  for (const f of ["invoices.json", "costs.json", "jpk_files.json", "pit_rows.json", "zus_rows.json"]) put(`${snap}/${f}`, []);
  put(`${snap}/account.json`, [{ firm: { tax_id: "1111111111" } }]);
  put(".config/ksiegowosc/tax.json", { firmStart: "2026-02-02" });
  const d = await src.load();
  expect(d.snapshot).toBe(join(home, snap));
  expect(d.settings.firmStart).toBe("2026-02-02");
  expect(d.books).toEqual({ sales: [], buys: [] });
  expect(d.account[0].firm.tax_id).toBe("1111111111");
  expect(d.inf).toEqual({ saf: [], pit: [], zus: [] });
  expect(await opts.gate!(d, "2026-12-08")).toEqual({ months: [], points: [] });
  expect(gates).toEqual([[join(home, snap), "2026-02-02", "2026-12-08"]]);
});

test("the contract comes from HOME's config", () => {
  const { opts } = serverParts({ env: {}, home });
  expect(opts.contract!()).toBeUndefined();
  put(".config/ksiegowosc/contract.json", { client: "Klient Testowy", rates: [] });
  expect(opts.contract!()).toEqual({ client: "Klient Testowy", rates: [] });
});

test("the agent: Claude Code when it is found, else the API route with the library and key under HOME", async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const cli: string[] = [], api: unknown[] = [];
    const deps: MainDeps = {
      home,
      askCli: async (d, q, h) => { cli.push(`${d.claude}|${q}|${h!.length}`); return answer; },
      ask: async (d, q) => {
        const db = d.db();
        expect(d.db()).toBe(db); // opened once
        api.push([q, d.key(), existsSync(join(home, ".local/share/ksiegowosc/legal.db"))]);
        return answer;
      },
    };
    const own = join(home, "claude-bin");
    writeFileSync(own, "");
    expect(await serverParts({ ...deps, env: {}, which: () => own }).opts.ask!("q1", [{ q: "a", a: "b" }])).toEqual(answer);
    expect(cli).toEqual([`${own}|q1|1`]);
    put(".config/ksiegowosc/anthropic_key", "sk-made-up\n");
    const parts = serverParts({ ...deps, env: { KSIEGOWOSC_AGENT: "api" }, which: () => own });
    await parts.opts.ask!("q2", []);
    expect(api).toEqual([["q2", "sk-made-up", true]]);
    await serverParts({ ...deps, env: {}, which: () => null }).opts.ask!("q3", []);
    expect(api).toHaveLength(2);
    expect(cli).toHaveLength(1);
  } finally {
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  }
});

test("start: listens on 127.0.0.1 at PORT and says so", async () => {
  const lines: string[] = [];
  let seen: { hostname: string; port: number; fetch: (r: Request) => Response | Promise<Response> } | undefined;
  const s = start({ env: { PORT: "8799" }, home, chromium: join(home, "no-chromium"), log: (l) => lines.push(l), serve: (o) => { seen = o; return { hostname: o.hostname, port: o.port }; } });
  expect(seen).toMatchObject({ hostname: HOST, port: 8799, idleTimeout: 0 }); // or a paused phone loses its backup copy
  expect(s).toEqual({ hostname: "127.0.0.1", port: 8799 });
  expect(lines).toEqual(["listening on http://127.0.0.1:8799 (local only)"]);
  expect((await seen!.fetch(new Request("http://localhost:8799/api/health"))).status).toBe(401);
});

test("start: the real Bun.serve on a free port, closed again", async () => {
  const lines: string[] = [];
  const s = start({ env: { PORT: "0" }, home, chromium: join(home, "no-chromium"), log: (l) => lines.push(l) }) as unknown as { port: number; stop(force?: boolean): Promise<void> };
  try {
    expect(lines[0]).toMatch(/^listening on http:\/\/127\.0\.0\.1:\d+ \(local only\)$/);
    expect((await fetch(`http://127.0.0.1:${s.port}/api/health`)).status).toBe(401);
  } finally {
    await s.stop(true);
  }
});
