// The bank link renewed from the phone (tools/bank/src/relink.ts, docs/bank.md). GET /api/bank: the bank, the
// link's end and if the phone can renew it; POST /api/bank/link: the bank's login address for the phone's browser.
// Both behind the passkey session. The bank sends the browser back to /bank/callback, which finishes it.
import type { Hono } from "hono";
import type { RelinkState } from "@ksiegowosc/bank/relink";

export interface Relink {
  state(): RelinkState;
  start(): Promise<{ bank: string; url: string }>;
  finish(code: string): Promise<{ ok: boolean; msg: string }>;
}

const NONE: RelinkState = { bank: null, linked: false, until: null, daysLeft: null, note: null, ready: false };

export function bankLinkRoute(app: Hono, relink: Relink | undefined): void {
  app.get("/api/bank", (c) => c.json(relink ? relink.state() : NONE));
  app.post("/api/bank/link", async (c) => {
    if (!relink) return c.json({ error: "the bank link is off" }, 503);
    try {
      return c.json(await relink.start());
    } catch (e) {
      return c.json({ error: (e as Error).message }, 409);
    }
  });
}
