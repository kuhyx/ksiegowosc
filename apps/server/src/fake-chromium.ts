// For the tests of cdp.ts and its users: a fake Chromium, a script that serves the DevTools list on the port it is
// given (0: a free one, written to DevToolsActivePort in the profile as the real one does) and a socket that answers each command by its id (no real browser, no web). Runtime.evaluate answers by
// the expression: "boom" throws, "silent" throws with no text, "none" gives nothing, "bad" is a protocol error;
// any other is echoed. A script that taps or rings (touchScript) gives "none" when it names "missing", else "ok".
// Page.captureScreenshot gives the bytes "JPEG" in base64. Page.printToPDF gives "%PDF " and the HTML last set by
// Page.setDocumentContent; that HTML "bad" is a protocol error, "die" ends the browser (a crash).
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function fakeChromium(): string {
  const f = join(mkdtempSync(join(tmpdir(), "fake-chromium-")), "chromium");
  writeFileSync(f, `#!/usr/bin/env bun
const port = Number(process.argv.find((a) => a.startsWith("--remote-debugging-port="))!.split("=")[1]);
const profile = process.argv.find((a) => a.startsWith("--user-data-dir="))!.split("=")[1];
const page = process.argv.at(-1);
let doc = "";
const answer = (method, p) => {
  if (method === "Page.captureScreenshot") return { result: { data: Buffer.from("JPEG").toString("base64") } };
  if (method === "Page.getFrameTree") return { result: { frameTree: { frame: { id: "F" } } } };
  if (method === "Page.setDocumentContent") {
    if (p.html === "die") process.exit(1);
    if (p.html === "bad") return { error: { message: "no document" } };
    doc = p.html;
  }
  if (method === "Page.printToPDF") return { result: { data: Buffer.from("%PDF " + doc).toString("base64") } };
  if (method !== "Runtime.evaluate") return { result: {} };
  const e = p.expression;
  if (e === "bad") return { error: { message: "no such thing" } };
  if (e === "boom") return { result: { exceptionDetails: { exception: { description: "Error: boom" } } } };
  if (e === "silent") return { result: { exceptionDetails: {} } };
  if (e === "none") return { result: {} };
  if (e.includes("new RegExp")) return { result: { result: { value: e.includes("missing") ? "none" : "ok" } } };
  return { result: { result: { value: "ran " + e + " in " + page } } };
};
const server = Bun.serve({ port, hostname: "127.0.0.1",
  fetch(req, srv) {
    if (new URL(req.url).pathname === "/json") return Response.json([{ type: "other", url: "x" }, { type: "page", url: page, webSocketDebuggerUrl: "ws://127.0.0.1:" + srv.port + "/ws" }]);
    return srv.upgrade(req) ? undefined : new Response("no", { status: 400 });
  },
  websocket: { message(ws, m) {
    const j = JSON.parse(String(m));
    ws.send(JSON.stringify({ method: "Page.loadEventFired" }));
    ws.send(JSON.stringify({ id: j.id, ...answer(j.method, j.params) }));
  } } });
if (!port) await Bun.write(profile + "/DevToolsActivePort", server.port + "\\n/devtools/browser/x");
`);
  chmodSync(f, 0o755);
  return f;
}
