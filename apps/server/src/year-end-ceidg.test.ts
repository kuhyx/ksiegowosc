import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { yearEndRoute } from "./year-end-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

// GET /api/year-end's e-Doręczenia step from CEIDG: the API with a key, else the public search. A made-up firm, no books.
const data = () => ({ snapshot: "/x/2026-12-12T08-00-00", books: { sales: [], buys: [] }, settings: { pit11From: {}, jobs: {} } as any,
  account: { company_data: { tax_id: "525-000-00-00" } } });
function app(over: any = {}) {
  const home = mkdtempSync(join(tmpdir(), "ye-ceidg-")), config = join(home, "conf");
  mkdirSync(config);
  const h = new Hono();
  yearEndRoute(h, { load: async () => data(), today: () => "2026-12-12" as any, config, manual: join(home, "manual"), documents: join(home, "docs"),
    pdf: () => undefined, ...over });
  return { h, config };
}
const post = (body?: unknown) =>
  ({ method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? "x" : JSON.stringify(body) });

test("the CEIDG key: refused unless a JWT CEIDG takes; then kept and used", async () => {
  const calls: string[] = [];
  let ok = false;
  const fetch: any = async (url: string, init: any) => {
    calls.push(init.headers.Authorization);
    if (!ok) return new Response(null, { status: 401 });
    return Response.json({ firma: [{ status: "AKTYWNY", rokPkd: "2025", pkdGlowny: { kod: "6210B" }, adresDoreczenElektronicznych: "AE:PL-9" }] });
  };
  const a = app({ fetch });
  expect(await (await a.h.request("/api/year-end/ceidg-key", post())).json()).toEqual({ error: "To nie wygląda na klucz API CEIDG (trzy części oddzielone kropkami)." });
  const bad = await a.h.request("/api/year-end/ceidg-key", post({ value: "a.b.c" }));
  expect([bad.status, await bad.json()]).toEqual([400, { error: "CEIDG nie przyjął klucza (CEIDG 401)." }]);
  expect(existsSync(join(a.config, "ceidg-token"))).toBe(false);
  ok = true;
  expect(await (await a.h.request("/api/year-end/ceidg-key", post({ value: " a.b.c " }))).json()).toEqual({ said: "Klucz zapisany: aplikacja sprawdza teraz CEIDG sama." });
  expect(readFileSync(join(a.config, "ceidg-token"), "utf8")).toBe("a.b.c\n");
  const j: any = await (await a.h.request("/api/year-end")).json();
  expect(j.steps.find((s: any) => s.title === "Skrzynka e-Doręczeń").state).toBe("done");
  expect(calls).toEqual(["Bearer a.b.c", "Bearer a.b.c", "Bearer a.b.c"]);
  ok = false;
  expect(((await (await a.h.request("/api/year-end")).json()) as any).warnings).toEqual(["CEIDG: CEIDG 401"]);
});

test("with no CEIDG key, the public search's answer feeds the e-Doręczenia step (asked by the firm's NIP)", async () => {
  const asked: string[] = [];
  const a = app({ publicAde: (nip: string, today: string) => (asked.push(`${nip} ${today}`), { at: today, ade: "AE:PL-5" }),
    sentMail: (year: number) => asked.push(`sent ${year}`) });
  const j: any = await (await a.h.request("/api/year-end")).json();
  expect(asked).toEqual(["sent 2026", "5250000000 2026-12-12"]);
  expect(j.steps.find((s: any) => s.title === "Skrzynka e-Doręczeń").copies[0].value).toBe("AE:PL-5");
  expect(j.source).toContain("wyszukiwarka firm CEIDG, wniosek CEIDG z biura");
});

test("CEIDG's search with no address: Gmail is asked, from the CEIDG-1 day on; with an address it is not", async () => {
  const asked: string[] = [];
  const mailAde = (today: string, since: string) => (asked.push(`${today} ${since}`), { at: today, ade: "AE:PL-6", created: "2026-06-02", active: "2026-06-22" });
  const down = app({ publicAde: (_: string, today: string) => ({ at: today, error: "przerwa serwisowa w CEIDG" }), mailAde });
  const j: any = await (await down.h.request("/api/year-end")).json();
  expect(j.steps.find((s: any) => s.title === "Skrzynka e-Doręczeń").copies[0].value).toBe("AE:PL-6");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toStartWith("2026-12-12 ");
  await app({ publicAde: (_: string, today: string) => ({ at: today, ade: "AE:PL-5" }), mailAde }).h.request("/api/year-end");
  expect(asked).toHaveLength(1);
});

test("POST /api/year-end/ade/check starts a check of the box the last GET found; the step then shows where it is", async () => {
  const started: string[] = [];
  let state: any = null;
  const adeCheck = { state: () => state, start: (ade: string) => (started.push(ade), state = { at: "t", state: "waiting", link: "mobywatel://q", sent: true }) };
  const a = app({ publicAde: (_: string, today: string) => ({ at: today, ade: "AE:PL-5" }), adeCheck });
  expect((await a.h.request("/api/year-end/ade/check", { method: "POST" })).status).toBe(400); // no GET yet
  await a.h.request("/api/year-end");
  expect(await (await a.h.request("/api/year-end/ade/check", { method: "POST" })).json()).toMatchObject({ state: "waiting" });
  expect(started).toEqual(["AE:PL-5"]);
  const j: any = await (await a.h.request("/api/year-end")).json();
  expect(j.steps.find((s: any) => s.title === "Skrzynka e-Doręczeń").links[0]).toEqual({ label: "Zaloguj w mObywatelu", url: "mobywatel://q" });
  expect((await app().h.request("/api/year-end/ade/check", { method: "POST" })).status).toBe(400); // no checker
});
