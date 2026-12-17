import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveCliDefaults, archiveCmd } from "./archive-cli";
import { ProviderClient, type FetchFn } from "./client";

const temp = () => mkdtempSync(join(tmpdir(), "arch-cli-"));

/** A fake provider with one KPiR month, one sent JPK and a KSeF rate limit; never the network. */
function client(): () => ProviderClient {
  const routes: Record<string, unknown> = {
    "/books.json": { entities: [{ id: 1, period: "2026-10-01" }] },
    "/books/1.json": { id: 1, lines: [] },
    "/saf_v7_files.json": { entities: [{ id: 5, period: "2026-10-01", status: "sent" }] },
    "/saf_v7_files/5.json": { id: 5 },
  };
  const fetch: FetchFn = async (url) => {
    const path = new URL(url).pathname.replace(/^\/v3/, "");
    if (path === "/ksef2/import/incomes.json") return new Response("rate limit", { status: 429 });
    return Response.json(routes[path] ?? { entities: [] });
  };
  return () => new ProviderClient({ apiKey: "k", fetch, sleep: async () => {}, log: () => {} });
}

test("archive: into a dated folder under the home, PDFs when chromium is there, the rate limit and the manual checklist", async () => {
  const home = temp(), log: string[] = [], pdfs: string[] = [];
  try {
    await archiveCmd("archive", undefined, client(), "2026-10-01", {
      home, log: (s) => void log.push(s), now: () => new Date("2026-11-15T10:20:30Z"),
      which: (b) => (b === "google-chrome" ? "/usr/bin/google-chrome" : null), pdf: (_h, f) => void pdfs.push(f),
    });
    const out = join(home, ".local/share/ksiegowosc/provider-archive/2026-11-15T10-20-30");
    expect(existsSync(join(out, "SHA256SUMS"))).toBe(true);
    expect(pdfs).toEqual([join(out, "kpir", "kpir-2026-10.pdf")]);
    expect(log).toContain(`\nsaved to ${out} (mode 700, SHA256SUMS inside; the nightly backup takes it)`);
    expect(log.find((l) => l.includes("step(s) failed"))).toContain("KSeF incomes 2026-10-01");
    expect(log).toContain("The provider allows few KSeF list calls per hour: run `archive` again in an hour.");
    expect(log.slice(-3)).toEqual(["[ ] JPK_V7M 2026-10: XML and UPO", "[ ] Dokumenty: each file of the folder (Urzędowe, UPO, Startowe, Pozostałe)",
      `files in ${join(home, ".local/share/ksiegowosc/provider-manual")}: 0`]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("archive into a given folder, no chromium: no PDFs, nothing failed", async () => {
  const home = temp(), out = join(home, "out"), log: string[] = [];
  const quiet: FetchFn = async () => Response.json({ entities: [] });
  try {
    await archiveCmd("archive", out, () => new ProviderClient({ apiKey: "k", fetch: quiet }), "2026-10-01",
      { home, log: (s) => void log.push(s), now: () => new Date("2026-10-15T10:00:00Z"), which: () => null });
    expect(existsSync(join(out, "SHA256SUMS"))).toBe(true);
    expect(log.some((l) => l.includes("failed") || l.includes("rate limit"))).toBe(false);
    expect(log.at(-2)).toBe("[ ] Dokumenty: each file of the folder (Urzędowe, UPO, Startowe, Pozostałe)");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("archive-manual: no browser found, each new download moves to the manual folder until the time is up", async () => {
  const home = temp(), dl = join(home, "dl"), log: string[] = [];
  mkdirSync(dl), writeFileSync(join(dl, "old.pdf"), "x");
  let t = Date.parse("2026-11-15T10:00:00Z");
  try {
    await archiveCmd("archive-manual", "1", () => { throw new Error("no API here"); }, "2026-10-01", {
      home, log: (s) => void log.push(s), now: () => new Date(t), which: () => null, xdgDownload: () => dl,
      open: () => { throw new Error("no browser to open"); },
      sleep: async (ms) => { if (t === Date.parse("2026-11-15T10:00:00Z")) writeFileSync(join(dl, "UPO_10.2026.pdf"), "u"); t += ms * 15; },
    });
    const manual = join(home, ".local/share/ksiegowosc/provider-manual");
    expect(readdirSync(manual)).toEqual(["UPO_10.2026.pdf"]);
    expect(readdirSync(dl)).toEqual(["old.pdf"]);
    expect(log[0]).toBe("open https://app.provider.example/ in your browser");
    expect(log[1]).toContain(`Each new file in ${dl} moves to ${manual}. This runs 1 min`);
    expect(log).toContain("saved UPO_10.2026.pdf");
    expect(log.slice(-3)).toEqual(["\ntime is up:", "[x] Dokumenty: each file of the folder (Urzędowe, UPO, Startowe, Pozostałe)", `files in ${manual}: 1`]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("archive-manual: opens the first browser found in the tool's profile; ~/Downloads when xdg-user-dir fails or names nothing", async () => {
  const home = temp(), log: string[] = [], opened: [string, string[]][] = [];
  try {
    for (const xdgDownload of [() => { throw new Error("no xdg-user-dir"); }, () => ""]) {
      await archiveCmd("archive-manual", "0", () => { throw new Error("no API here"); }, "2026-10-01", {
        home, log: (s) => void log.push(s), now: () => new Date("2026-11-15T10:00:00Z"), xdgDownload,
        which: (b) => (b === "chromium" || b === "brave" ? `/usr/bin/${b}` : null), open: (b, a) => void opened.push([b, a]),
      });
    }
    expect(opened[0]).toEqual(["/usr/bin/chromium", [`--user-data-dir=${join(home, ".local/share/ksiegowosc/chrome-profile")}`, "--no-first-run", "https://app.provider.example/"]]);
    expect(opened).toHaveLength(2);
    expect(log[0]).toContain(`Each new file in ${join(home, "Downloads")} moves to`);
    expect(log.filter((l) => l === "\ntime is up:")).toHaveLength(2);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the real defaults: clock, console, PATH lookup, a sleep, a detached start and xdg-user-dir (with a temp HOME)", async () => {
  const d = archiveCliDefaults(), home = temp(), realHome = process.env.HOME, realLog = console.log, said: string[] = [];
  try {
    expect(d.now()).toBeInstanceOf(Date);
    expect(d.which("no-such-program-ksiegowosc")).toBeNull();
    await d.sleep(0);
    d.open("true", []);
    console.log = (s: string) => void said.push(s);
    d.log("hello");
    console.log = realLog;
    expect(said).toEqual(["hello"]);
    process.env.HOME = home;
    try { expect(typeof d.xdgDownload()).toBe("string"); } catch (e) { expect(e).toBeInstanceOf(Error); } // the tool may be missing
  } finally {
    console.log = realLog;
    process.env.HOME = realHome;
    rmSync(home, { recursive: true, force: true });
  }
});
