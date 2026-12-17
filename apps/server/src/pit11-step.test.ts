import { expect, test } from "bun:test";
import { Hono } from "hono";
import { EUS, pit11Route, pit11Step } from "./pit11-step";

/* eslint-disable @typescript-eslint/no-explicit-any */

test("the PIT-11 step: none without another payer; to do with the e-Urząd key; done once read", () => {
  expect(pit11Step({ pit11From: {} } as any, 2026)).toBeNull();
  const todo = pit11Step({ pit11From: { 2026: "Firma X" } } as any, 2026)!;
  expect([todo.state, todo.due, todo.links]).toEqual(["todo", "2027-03-01", [{ label: "Otwórz e-Urząd Skarbowy", url: EUS }]]);
  expect(todo.action).toEqual({ label: "Pobierz z e-Urzędu", path: "/api/year-end/pit11", browse: { url: EUS, prefix: "PIT-11" } });
  expect(todo.lines[1]).toContain("Twój e-PIT > Dokumenty");
  const done = pit11Step({ pit11From: { 2026: "Firma X" }, jobs: { 2026: [{ payer: "Firma X", pay: "1.00", advance: "0.00" }] } } as any, 2026)!;
  expect([done.state, done.action, done.lines]).toEqual(["done", undefined,
    ["Wczytany: Firma X: przychód 1.00 zł, zaliczka 0.00 zł. PIT-36 (podgląd) już go liczy."]]);
});

test("POST /api/year-end/pit11 reads the new files first, then says what tax.json holds", async () => {
  const jobs: Record<number, unknown[]> = {}, h = new Hono();
  let reads = 0;
  pit11Route(h, { settings: async () => ({ jobs } as any), year: () => 2026, pit11: () => void reads++ });
  const said = async () => (await (await h.request("/api/year-end/pit11", { method: "POST" })).json()).said;
  expect(await said()).toBe("Nie ma jeszcze PIT-11 za 2026: ani w Pobranych, ani z telefonu.");
  jobs[2026] = [{ payer: "Firma X", pay: "1000.00", advance: "120.00", file: "/z-telefonu/PIT-11 a.pdf" }];
  expect(await said()).toBe("PIT-11 za 2026 wczytany: Firma X: przychód 1000.00 zł, zaliczka 120.00 zł (PIT-11 a.pdf).");
  expect(reads).toBe(2);
  const bare = new Hono();
  pit11Route(bare, { settings: async () => ({} as any), year: () => 2026 });
  expect((await (await bare.request("/api/year-end/pit11", { method: "POST" })).json()).said).toStartWith("Nie ma jeszcze");
});
