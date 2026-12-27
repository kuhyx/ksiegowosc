// Made-up books for the tests of "Do zrobienia" (due-steps.test.ts, due-list.test.ts).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { gr, taxMicroAccount } from "@ksiegowosc/domain";
import type { DueRow } from "@ksiegowosc/provider-export/due";
import type { Data } from "./app";
import { type DueFacts, type DueStepsDeps, dueStepsRoute } from "./due-steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const NIP = "9999999999", REF = "0123456789abcdef0123456789abcdef";
export const row = (kind: string, o: Record<string, unknown> = {}): DueRow => ({ date: "2026-12-28", kind, period: "2026-11", amount: gr(0), what: "w", check: "", ...o }) as DueRow;
export const biuro = (amount: number, status = "unpaid", done = false) => ({ provider: { amount: gr(amount), status, done } });
export const facts = (o: Partial<DueFacts> = {}): DueFacts => ({ today: "2026-12-10" as any, ids: { nip: NIP, zusAccount: taxMicroAccount(NIP), warnings: [] },
  qr: (t) => ({ ...t, qr: null }), draByAccountant: true, email: "biuro@example.com", ...o });

// The route, on a firm of two months: ulga na start ends with December, the accountant's address is known.
export const settings: any = { taxOffice: "0202", firmStart: "2027-06-15", sickness: false, cut: {}, pit11From: { 2027: "Firma Zlecająca" }, jobs: {}, draFiledBy: "accountant" };
export const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
  buyer: { name: "Example Client Ltd", country: "GB" }, ksef: { mode: "outside" as const } });
export const data = (o: any = {}): Data => ({ snapshot: "s", settings: { ...settings, ...o }, books: { sales: ["2027-10", "2027-11"].map(sale), buys: [] } as any,
  account: { firm: { tax_id: NIP }, taxSetup: { zusAccountNo: taxMicroAccount(NIP) } } as any, inf: { saf: [], pit: [], zus: [] } });
export function serve(o: Partial<DueStepsDeps> = {}, d = data(), today = "2027-12-10") {
  const app = new Hono();
  dueStepsRoute(app, { load: async () => d, today: () => today as any, ...o });
  return async (path: string, init?: RequestInit) => { const r = await app.request(path, init); return { status: r.status, body: await r.json() as any }; };
}
export function home(acc: object) {
  const h = mkdtempSync(join(tmpdir(), "due-steps-")), documents = join(h, "documents");
  mkdirSync(documents);
  writeFileSync(join(h, "accountant.json"), JSON.stringify(acc));
  return { config: h, documents };
}
