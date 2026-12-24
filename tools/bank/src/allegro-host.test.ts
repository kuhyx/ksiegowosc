// The native host: framed messages in and out, an import from the page, errors as { error }; setup wires the browser.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXT_DIR, EXT_ID, HOST, type Hidden, answer, frame, hidden, readMessage, setup } from "./allegro-host";
import { PAGE } from "./fake-allegro";

const home = () => mkdtempSync(join(tmpdir(), "ks-host-"));
const unframe = (b: Uint8Array) => JSON.parse(Buffer.from(b).subarray(4).toString("utf8"));
const stream = (...parts: Uint8Array[]) => new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(p); } }); // never closes, as Chrome's stdin

test("readMessage: one framed message across chunks, without waiting for the end; a cut one is what came", async () => {
  const f = frame({ text: "abc" });
  expect(unframe(await readMessage(stream(f.subarray(0, 2), f.subarray(2, 9), f.subarray(9))))).toEqual({ text: "abc" });
  const short = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(f.subarray(0, 3)); c.close(); } });
  expect((await readMessage(short)).length).toBe(3);
});

test("answer: the page's orders saved; no text, no orders or a cut frame are an error", () => {
  const h = home();
  expect(unframe(answer(h, Buffer.from(frame({ text: PAGE }))))).toEqual({ found: 4, added: 4, orders: 4 });
  expect(unframe(answer(h, Buffer.from(frame({ text: PAGE }))))).toEqual({ found: 4, added: 0, orders: 4 });
  expect(unframe(answer(h, Buffer.from(frame({}))))).toEqual({ error: "send { text }: the page Kupione" });
  expect(unframe(answer(h, Buffer.from(frame({ text: "hello" })))).error).toMatch(/no Allegro orders/);
  expect(unframe(answer(h, Buffer.from([1])))).toHaveProperty("error");
});

test("setup: the host manifest for the extension alone, the extension added once to the browser's flags", () => {
  const h = home(), host = join(h, "host.ts"), flags = join(h, ".config/helium-browser-flags.conf");
  writeFileSync(host, "");
  expect(setup(h, host).at(-1)).toMatch(/restart the browser once/);
  const m = JSON.parse(readFileSync(join(h, `.config/net.imput.helium/NativeMessagingHosts/${HOST}.json`), "utf8"));
  expect(m).toMatchObject({ name: HOST, path: host, type: "stdio", allowed_origins: [`chrome-extension://${EXT_ID}/`] });
  expect(readFileSync(flags, "utf8")).toBe(`--load-extension=${EXT_DIR}\n`);
  writeFileSync(flags, "--password-store=basic\n--load-extension=/a,/b\n");
  setup(h, host), setup(h, host);
  expect(readFileSync(flags, "utf8")).toBe(`--password-store=basic\n--load-extension=/a,/b,${EXT_DIR}\n`);
  expect(JSON.parse(readFileSync(join(EXT_DIR, "manifest.json"), "utf8")).name).toBe("ksiegowosc-allegro");
});

/** A PC where the browser is `open` or not, the last import `ago` ms back, and the hidden browser imports after `after` waits. */
function fake(open: boolean, ago: number, after = Infinity) {
  const log: string[] = [];
  let last = 1e9 - ago, waits = 0;
  const h: Hidden = {
    open: () => open,
    last: () => last,
    launch: () => (log.push("launch"), { stop: async () => void log.push("stop") }),
    sleep: async () => void (++waits >= after && (last = 2e9)),
    now: () => 1e9,
  };
  return { h, log, waits: () => waits };
}

test("hidden: nothing when the browser is open or the orders came in 20 h; else the browser on a hidden screen until they come", async () => {
  const H = 3600_000;
  let f = fake(true, 30 * H);
  expect(await hidden(f.h)).toMatch(/the browser is open/), expect(f.log).toEqual([]);
  f = fake(false, 19 * H);
  expect(await hidden(f.h)).toBe("Allegro read today"), expect(f.log).toEqual([]);
  f = fake(false, 21 * H, 3);
  expect(await hidden(f.h)).toBe("Allegro read on a hidden screen");
  expect(f.log).toEqual(["launch", "stop"]), expect(f.waits()).toBe(4); // and one more for the extension
  f = fake(false, 1e9); // no orders ever, and none come: a login, or Allegro's check
  expect(await hidden(f.h)).toMatch(/no orders in 5 minutes/);
  expect(f.log).toEqual(["launch", "stop"]), expect(f.waits()).toBe(60);
});
