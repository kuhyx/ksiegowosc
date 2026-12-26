import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluate, inPage, keptPrinter, withPage } from "./cdp";
import { fakeChromium } from "./fake-chromium";

const chromium = fakeChromium();

test("inPage runs the expression in the page over the DevTools socket, then stops Chromium and drops its profile", async () => {
  const port = 9950;
  expect(await inPage("https://example.test/p/", "1+1", { chromium, wait: 0, port })).toBe("ran 1+1 in https://example.test/p/");
  expect(existsSync(join(tmpdir(), `ksiegowosc-cdp-${port}`))).toBe(false);
  await expect(inPage("https://example.test/p/", "boom", { chromium, wait: 0, port })).rejects.toThrow("Error: boom");
  await expect(inPage("https://example.test/p/", "silent", { chromium, wait: 0 })).rejects.toThrow("błąd strony");
  expect(await inPage("https://example.test/p/", "none", { chromium, wait: 0 })).toBe("");
});

test("withPage sends several commands, each answered by its id; a protocol error rejects that one", async () => {
  const out = await withPage("https://example.test/", async (send) => {
    await send("Emulation.setDeviceMetricsOverride", { width: 1 });
    await expect(evaluate(send, "bad")).rejects.toThrow("Runtime.evaluate: no such thing");
    return [await evaluate(send, "a"), await evaluate(send, "b")];
  }, { chromium, wait: 0, size: [800, 600] });
  expect(out).toEqual(["ran a in https://example.test/", "ran b in https://example.test/"]);
});

test("withPage gives up when Chromium shows no page", async () => {
  await expect(inPage("https://example.test/", "1", { chromium: "/bin/true", wait: 0, tries: 2 })).rejects.toThrow("Chromium nie ruszył");
});

test("withPage keeps a lasting profile, adds the flags and hands each event over", async () => {
  const profile = join(tmpdir(), `cdp-keep-${process.pid}`), events: string[] = [];
  mkdirSync(profile, { recursive: true });
  expect(await withPage("https://example.test/", (send) => evaluate(send, "a"), { chromium, wait: 0, profile, flags: ["--disable-extensions"],
    onEvent: (e) => events.push(e.method) })).toBe("ran a in https://example.test/");
  expect(existsSync(profile)).toBe(true);
  expect(events).toContain("Page.loadEventFired");
});

test("Chromium takes a free port itself: one that another program has, as an old port file names, stops nothing", async () => {
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json([]) }), random = Math.random;
  const profile = join(tmpdir(), `cdp-port-${process.pid}`);
  mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, "DevToolsActivePort"), `${other.port}\n/devtools/browser/old`);
  Math.random = () => (other.port! - 9300) / 600; // the port a random pick used to give
  try {
    expect(await inPage("https://example.test/", "a", { chromium, wait: 0, profile, tries: 25 })).toBe("ran a in https://example.test/");
    const pr = keptPrinter({ chromium });
    expect((await pr.print("p")).toString()).toBe("%PDF p");
    await pr.close();
  } finally {
    Math.random = random;
    other.stop(true);
  }
});

test("keptPrinter: one Chromium for many prints, one at a time; a new one after a crash or the idle time", async () => {
  const pr = keptPrinter({ chromium, port: 9951 });
  pr.warm();
  pr.warm(); // already starting: the same one
  const [a, b] = await Promise.all([pr.print("<p>a</p>"), pr.print("<p>b</p>")]);
  expect([a.toString(), b.toString()]).toEqual(["%PDF <p>a</p>", "%PDF <p>b</p>"]);
  await expect(pr.print("bad")).rejects.toThrow("Page.setDocumentContent: no document");
  expect((await pr.print("c")).toString()).toBe("%PDF c"); // a failed print does not stop the next
  await expect(pr.print("die")).rejects.toThrow("Chromium zamknięty");
  await Bun.sleep(100);
  expect((await pr.print("d")).toString()).toBe("%PDF d"); // started again
  await pr.close();
  expect(existsSync(join(tmpdir(), "ksiegowosc-print-9951"))).toBe(false);
  await pr.close(); // none open: nothing to do

  const idle = keptPrinter({ chromium, idle: 50 });
  expect((await idle.print("e")).toString()).toBe("%PDF e");
  await Bun.sleep(400); // closed after 50 ms with no print
  expect((await idle.print("f")).toString()).toBe("%PDF f");
  await idle.close();

  const never = keptPrinter({ chromium: "/bin/true", tries: 2 });
  never.warm(); // a failed start is quiet here; a print says it
  await expect(never.print("x")).rejects.toThrow("Chromium nie ruszył");
  never.warm();
  await never.close(); // closing one that is still failing to start
});
