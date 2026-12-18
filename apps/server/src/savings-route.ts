// The app's Oszczędzanie tab (docs/spending.md). GET /api/savings: where the money goes, the limits, the wait list,
// the Allegro orders and your own notes, all from the bank tool (tools/bank/src/savings.ts), in zł and in Polish.
// POST /api/savings/allegro { text }: the Allegro page "Kupione", copied whole on the phone, added to the saved orders.
// Both behind the passkey session; nothing here asks the bank or Allegro anything.
import type { Hono } from "hono";
import type { Savings } from "@ksiegowosc/bank/savings";

export interface SavingsDeps {
  get(): Savings;
  importAllegro(text: string): { found: number; added: number; orders: number };
}

export function savingsRoute(app: Hono, deps: SavingsDeps | undefined): void {
  app.get("/api/savings", (c) => (deps ? c.json(deps.get()) : c.json({ error: "the savings tab is off" }, 503)));
  app.post("/api/savings/allegro", async (c) => {
    if (!deps) return c.json({ error: "the savings tab is off" }, 503);
    const body = await c.req.json().catch(() => null);
    if (typeof body?.text !== "string") return c.json({ error: "send { text }: the whole page, copied" }, 400);
    try {
      return c.json(deps.importAllegro(body.text));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
}
