#!/usr/bin/env bun
// The browser's native host for the extension tools/bank/allegro-ext (docs/spending.md): one message { text }, the page
// Kupione as the extension read it, in; importAllegro's counts, or { error }, out. Chrome frames each message with
// its length (4 bytes, little-endian) and keeps stdin open, so we read just that much. `bank allegro setup` wires it.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { importAllegro } from "./allegro-orders";

export const HOST = "pl.ksiegowosc.allegro";
/** The extension's id, fixed by the "key" in its manifest.json. */
export const EXT_ID = "nmjjlfdolldbdkjkilbfgbmgmhpipnfa";
export const EXT_DIR = join(import.meta.dir, "..", "allegro-ext");

export function frame(v: unknown): Uint8Array {
  const body = Buffer.from(JSON.stringify(v)), head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}

/** The first framed message of the stream, or what came before it ended. */
export async function readMessage(s: ReadableStream<Uint8Array>): Promise<Buffer> {
  const r = s.getReader();
  let buf = Buffer.alloc(0);
  while (buf.length < 4 || buf.length < 4 + buf.readUInt32LE(0)) {
    const { value, done } = await r.read();
    if (done) break;
    buf = Buffer.concat([buf, value]);
  }
  return buf;
}

export function answer(home: string, buf: Buffer): Uint8Array {
  try {
    const m = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString("utf8")) as { text?: unknown };
    if (typeof m?.text !== "string") throw new Error("send { text }: the page Kupione");
    return frame(importAllegro(home, m.text));
  } catch (e) {
    return frame({ error: (e as Error).message });
  }
}

/**
 * `bank allegro setup`: the host's manifest in the browser's NativeMessagingHosts (only the extension may call it), and the
 * extension added to --load-extension in helium-browser-flags.conf. Safe to run again; the browser takes it at its next start.
 */
export function setup(home: string, hostPath = join(import.meta.dir, "allegro-host.ts")): string[] {
  const manifest = join(home, ".config/net.imput.helium/NativeMessagingHosts", `${HOST}.json`);
  mkdirSync(dirname(manifest), { recursive: true });
  writeFileSync(manifest, `${JSON.stringify({ name: HOST, description: "ksiegowosc: Allegro orders from the page Kupione", path: hostPath, type: "stdio", allowed_origins: [`chrome-extension://${EXT_ID}/`] }, null, 2)}\n`);
  chmodSync(hostPath, 0o755);
  const flags = join(home, ".config/helium-browser-flags.conf");
  const lines = existsSync(flags) ? readFileSync(flags, "utf8").split("\n").filter((l) => l !== "") : [];
  const i = lines.findIndex((l) => l.startsWith("--load-extension="));
  if (i < 0) lines.push(`--load-extension=${EXT_DIR}`);
  else if (!lines[i]!.split(/[=,]/).includes(EXT_DIR)) lines[i] += `,${EXT_DIR}`;
  writeFileSync(flags, `${lines.join("\n")}\n`);
  return [`native host: ${manifest}`, `extension: ${EXT_DIR} (in ${flags})`, "restart the browser once; then it reads Allegro each day by itself"];
}

// stdin stays open (Chrome holds it), so we leave once the answer is out.
if (import.meta.main) await Bun.write(Bun.stdout, answer(homedir(), await readMessage(Bun.stdin.stream()))), process.exit(0);

/** What allegro-hidden.ts needs from the PC; tests pass fakes. */
export type Hidden = {
  open: () => boolean; // The browser has a window: its extension reads the page itself
  last: () => number; // ms of the last import (orders.json written), 0 if none
  launch: () => { stop: () => void | Promise<void> }; // the browser with your profile on a screen no one sees, on Kupione
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

/**
 * allegro-hidden.ts (ksiegowosc-remind's morning run): when the browser is shut (or runs with no window) and no import came in 20 h, it starts
 * on a hidden screen (xvfb-run) with your profile and login, opened on Kupione; its extension reads the page, and
 * it shuts once the orders are in (about a minute) or after 5 minutes (a login or Allegro's check: the morning
 * note asks after 30 days).
 */
export async function hidden(h: Hidden): Promise<string> {
  if (h.open()) return "the browser is open: its extension reads Allegro";
  const before = h.last();
  if (h.now() - before < 20 * 3600_000) return "Allegro read today";
  const run = h.launch();
  try {
    for (let i = 0; i < 60; i++) {
      await h.sleep(5000);
      if (h.last() > before) return await h.sleep(5000), "Allegro read on a hidden screen"; // the extension saves its day
    }
    return "no orders in 5 minutes: logged out of Allegro, or its check?";
  } finally {
    await run.stop();
  }
}
