// The list "Do zrobienia" (GET /api/due): what each row asks of you, and what it waits for. Made-up books only.
import { expect, test } from "bun:test";
import { utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { type DueStepsDeps, dueNote, jpkWaits, monthName } from "./due-steps";
import { REF, biuro, data, home, row, serve } from "./fake-due";

/* eslint-disable @typescript-eslint/no-explicit-any */

test("dueNote: what a row asks, in a few words; no pay at 0", () => {
  expect(monthName("2026-11")).toBe("listopad 2026");
  expect(dueNote(row("JPK_V7M"))).toBe("wyślij plik");
  expect(dueNote(row("JPK_V7M", biuro(12300)))).toBe("wyślij plik, zapłać");
  expect(dueNote(row("JPK_V7M", biuro(12300, "sent")))).toBe("zapłać");
  expect(dueNote(row("ZUS", { amount: gr(43254) }))).toBe("zapłać");
  expect(dueNote(row("ZUS", { amount: undefined, ...biuro(0, "draft") }))).toBe("miesiąc jeszcze trwa");
  expect(dueNote(row("ZUS", biuro(43254, "paid", true)))).toBe("");
  expect(dueNote(row("tax-form"))).toBe("");
  // The file comes from the accountant: before it is here there is nothing to send; your answer with the UPO means it is sent.
  expect(dueNote(row("JPK_V7M"), null)).toBe("czeka na plik z biura");
  expect(dueNote(row("JPK_V7M", biuro(12300)), null)).toBe("czeka na plik z biura, zapłać");
  expect(dueNote(row("JPK_V7M", biuro(12300, "sent")), null)).toBe("zapłać");
  const mail = { id: "7", day: "2026-12-03", file: { folder: "firma", file: "jpk.xml" } };
  expect(dueNote(row("JPK_V7M"), mail)).toBe("wyślij plik");
  expect(dueNote(row("JPK_V7M"), { ...mail, answered: "2026-12-04" })).toBe("");
});

test("GET /api/due: each row with its sum to pay and its note; the ZUS forms the accountant agreed to send are not yours", async () => {
  const bare = serve();
  expect((await bare("/api/due?days=x")).status).toBe(400);
  const rows = (await bare("/api/due?days=60")).body.rows as any[];
  expect(rows.find((r) => r.kind === "JPK_V7M" && r.period === "2027-11")).toMatchObject({ pay: 0, note: "wyślij plik" });
  expect(rows.find((r) => r.kind === "ZUS" && r.period === "2027-11").note).toBe("zapłać");
  expect(rows.some((r) => r.kind === "ZUS-forms")).toBe(true);
  const agreed = serve({ yearEnd: home({ email: "biuro@example.com", zusAgreed: { 2027: "2027-12-03" } }) });
  expect((await agreed("/api/due?days=60")).body.rows.some((r: any) => r.kind === "ZUS-forms")).toBe(false);
  expect((await agreed("/api/due?days=60&all=1")).body.rows.find((r: any) => r.kind === "ZUS-forms").note).toBe("wysyła biuro");
});

test("GET /api/due: a JPK whose file has not come from the accountant waits, unless there is a sum to pay", async () => {
  const yearEnd = home({ email: "biuro@example.com" }), asked: string[][] = [];
  const jpk = { file: join(yearEnd.config, "jpk-mail.json"), documents: yearEnd.documents, gmail: async (args: string[]) => { asked.push(args); return ""; } };
  const november = async (o: Partial<DueStepsDeps>, d = data()) =>
    ((await serve(o, d)("/api/due?days=60")).body.rows as any[]).find((r) => r.kind === "JPK_V7M" && r.period === "2027-11");
  expect(await november({ yearEnd, jpk })).toMatchObject({ note: "czeka na plik z biura", waits: "plik JPK z biura" });
  expect(asked).toEqual([]); // the list only reads: jpk-watch.ts asks Gmail
  // The month still runs, no accountant, or no Gmail: nothing says that a file is on its way.
  const rows = (await serve({ yearEnd, jpk })("/api/due?days=60")).body.rows as any[];
  expect(rows.filter((r) => r.waits).map((r) => [r.kind, r.period])).toEqual(rows.filter((r) => r.kind === "JPK_V7M" && r.amount !== undefined).map((r) => [r.kind, r.period]));
  expect((await november({ yearEnd: home({}), jpk })).waits).toBeUndefined();
  expect((await november({ yearEnd })).waits).toBeUndefined();
  // VAT to pay is yours to do now, file or not.
  expect(jpkWaits(row("JPK_V7M", biuro(12300)), null)).toBeUndefined();
  writeFileSync(jpk.file, JSON.stringify({ "2027-11": { id: "7", day: "2027-12-03", file: { folder: "firma", file: "jpk.xml" } } }));
  const here = await november({ yearEnd, jpk });
  expect([here.note, here.waits]).toEqual(["wyślij plik", undefined]);
  // The UPO is here: just the way back to the accountant is left.
  writeFileSync(join(yearEnd.documents, "upo.pdf"), "x");
  const text = () => `Identyfikator dokumentu ${REF}\nCzęść deklaracyjna: 11/2027`;
  utimesSync(join(yearEnd.documents, "upo.pdf"), new Date("2027-12-04"), new Date("2027-12-04"));
  expect((await november({ yearEnd, jpk, text })).note).toBe("odeślij UPO");
});
