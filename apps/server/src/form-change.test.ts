import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { ACCEPTED, FILED, type FormChanges, type FormWatch, confirms, formChangeRoute, lookForm, readFormChanges, watchForm } from "./form-change";
import type { Mail } from "./smtp";

// Made-up mails, in CEIDG's words for a new firm and in those its guide gives for a change.
const from = (who: string, body: string) => `id 1 (thread 1)\nFrom: CEIDG <${who}>\nSubject: x\n\n${body}`;
const OK = from("ceidg-noreply@ceidg.gov.pl", "Wniosek poprawnie przyjęty przez CEIDG.");
const BAD = from("ceidg-noreply@ceidg.gov.pl", "Wniosek został odrzucony.");
const NEWS = from("info@biznes.gov.pl", "Nowości dla firm.");
const hit = (id: number, day: string, subject = "Statusy") => `${id}  ${day} 10:00:00 +0100\n  from CEIDG <ceidg-noreply@ceidg.gov.pl>\n  to jan@example.com\n  ${subject}  (thread ${id})\n`;
const account = { firm: { tax_id: "525-000-00-00", company_name: "Jan Kowalski Software", first_name: "Jan", last_name: "Kowalski" } };

function world(o: { mails?: Record<number, string>; list?: string; sent?: string; email?: string | null; changes?: FormChanges; send?: () => Promise<void> } = {}) {
  const config = mkdtempSync(join(tmpdir(), "form-")), out: Mail[] = [], told: string[] = [], asked: string[] = [];
  if (o.email !== null) writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: o.email ?? "ksiegowa@example.com" }));
  if (o.changes) writeFileSync(join(config, "form-change.json"), JSON.stringify(o.changes));
  const x: FormWatch = {
    load: async () => ({ account }), today: () => "2027-01-05" as never, config, tell: (l) => void told.push(l),
    gmail: async ([cmd, q]) => {
      asked.push(`${cmd} ${q}`);
      return cmd === "read" ? o.mails![Number(q)]! : q!.startsWith("in:sent") ? o.sent ?? "" : o.list ?? "";
    },
    send: async (m) => { await o.send?.(); out.push(m); },
  };
  return { x, o, out, told, asked, now: () => readFormChanges(config)["2027"] };
}
const filed = { 2027: { filed: "2027-01-01" } };

test("confirms: CEIDG's yes, not a refusal, a call to correct it or news", () => {
  expect(confirms(OK)).toBe(true);
  expect(confirms("Działalność została poprawnie zarejestrowana w CEIDG.")).toBe(true);
  expect(confirms("Statusy dotyczące dokonanego wpisu w CEIDG\nGUSWynik pozytywny / Akceptacja")).toBe(true);
  expect(confirms("Statusy dotyczące dokonanego wpisu w CEIDG\nGUSWynik negatywny")).toBe(false);
  expect(confirms("Wniosek złożony niepoprawnie.")).toBe(false);
  expect(confirms(BAD)).toBe(false);
  expect(confirms(NEWS)).toBe(false);
});

test("CEIDG confirms: the accountant gets one mail, you get a note, and the next look asks nothing", async () => {
  const w = world({ changes: filed, list: hit(3, "Mon, 04 Jan 2027") + hit(2, "Sat, 02 Jan 2027") + hit(1, "Thu, 31 Dec 2026"), mails: { 3: NEWS, 2: OK } });
  await Promise.all([lookForm(w.x), lookForm(w.x)]);
  expect(w.asked).toEqual(["search from:(ceidg.gov.pl OR biznes.gov.pl) after:2027/01/01", "read 2",
    'search in:sent to:ksiegowa@example.com subject:"Ryczałt od 1 stycznia 2027"']);
  expect(w.out).toHaveLength(1);
  expect(w.out[0]).toMatchObject({ to: "ksiegowa@example.com", subject: expect.stringContaining("Ryczałt od 1 stycznia 2027 (") });
  expect(w.out[0]!.text).toContain("stawka 12%. Wniosek o zmianę wpisu złożyłem w CEIDG 1 stycznia 2027, a CEIDG potwierdził go 2 stycznia 2027.");
  expect(w.now()).toEqual({ filed: "2027-01-01", accepted: "2027-01-02", told: "2027-01-05" });
  expect(w.told).toEqual(["CEIDG potwierdził ryczałt od 1 stycznia 2027. Mail do biura wysłany (ksiegowa@example.com)."]);
  await lookForm(w.x);
  expect([w.out.length, w.asked.length]).toEqual([1, 3]);
});

test("nothing goes: no change sent, no answer yet, news only, no network", async () => {
  for (const o of [{}, { changes: filed }, { changes: filed, list: hit(1, "Mon, 04 Jan 2027"), mails: { 1: NEWS } }]) {
    const w = world(o);
    await lookForm(w.x);
    expect([w.out, w.told, w.now()]).toEqual([[], [], (o as { changes?: FormChanges }).changes?.["2027"]] as never);
  }
  const off = world({ changes: filed });
  await lookForm({ ...off.x, gmail: async () => { throw new Error("offline"); } });
  expect([off.out, off.now()]).toEqual([[], { filed: "2027-01-01" }] as never);
});

test("a mail that is not a clear yes is told once and sends nothing; a later yes still goes", async () => {
  const w = world({ changes: filed, list: hit(1, "Mon, 04 Jan 2027", "Wniosek"), mails: { 1: BAD, 2: OK } });
  await lookForm(w.x);
  await lookForm(w.x);
  expect(w.out).toEqual([]);
  expect(w.told).toEqual(["Forma w 2027: CEIDG napisał „Wniosek”. Przeczytaj ten mail: nie widzę w nim potwierdzenia, więc biuro jeszcze nic nie dostało."]);
  w.o.list = hit(2, "Tue, 05 Jan 2027") + w.o.list;
  await lookForm(w.x);
  expect(w.out).toHaveLength(1);
  expect(w.now()).toEqual({ filed: "2027-01-01", accepted: "2027-01-05", told: "2027-01-05" });
});

test("a yes from biznes.gov.pl, which sends news too, is for you to read: nothing goes by itself", async () => {
  const w = world({ changes: filed, list: hit(1, "Mon, 04 Jan 2027", "Wniosek"), mails: { 1: from("info@biznes.gov.pl", "Wniosek poprawnie przyjęty.") } });
  await lookForm(w.x);
  expect([w.out.length, w.told.length, w.now()!.read!.id]).toEqual([0, 1, "1"]);
});

test("the mail that did not go is tried again and told once; one already in Sent does not go twice", async () => {
  let fail = true;
  const w = world({ changes: { 2027: { filed: "2027-01-01", accepted: "2027-01-04" } }, send: async () => { if (fail) throw new Error("Gmail nie przyjął"); } });
  await lookForm(w.x);
  await lookForm(w.x);
  expect(w.now()!.error).toBe("Gmail nie przyjął");
  expect(w.told).toHaveLength(1);
  fail = false;
  await watchForm(w.x, 1e6);
  expect([w.out.length, w.now()]).toEqual([1, { filed: "2027-01-01", accepted: "2027-01-04", told: "2027-01-05" }] as never);
  const sent = world({ changes: { 2027: { filed: "2027-01-01", accepted: "2027-01-02" } }, sent: hit(9, "Sun, 03 Jan 2027") });
  await lookForm(sent.x);
  expect([sent.out, sent.now()!.told]).toEqual([[], "2027-01-03"] as never);
  const nobody = world({ changes: { 2027: { filed: "2027-01-01", accepted: "2027-01-02" } }, email: null });
  await lookForm(nobody.x);
  expect(nobody.now()!.error).toContain("brak adresu biura");
});

test("the timer looks again by itself", async () => {
  const w = world({ changes: filed });
  await watchForm(w.x, 5);
  await Bun.sleep(40);
  expect(w.asked.length).toBeGreaterThan(1);
});

test("the keys: Wysłany keeps the day, Przyjęty sends the mail or says why not", async () => {
  const post = (w: ReturnType<typeof world>, path: string) => { const a = new Hono(); formChangeRoute(a, w.x); return a.request(path, { method: "POST" }); };
  const w = world();
  expect((await post(w, ACCEPTED)).status).toBe(400);
  expect((await post(w, FILED)).status).toBe(200);
  expect((await post(w, FILED)).status).toBe(200);
  expect(w.now()).toEqual({ filed: "2027-01-05" });
  expect(await (await post(w, ACCEPTED)).json()).toEqual({ said: "Mail do biura wysłany." });
  expect(w.out).toHaveLength(1);
  const r = await post(world({ changes: { 2027: { filed: "2027-01-01", accepted: "2027-01-02" } }, send: async () => { throw new Error("offline"); } }), ACCEPTED);
  expect([r.status, await r.json()]).toEqual([400, { error: "Mail nie wyszedł: offline" }]);
});
