import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import type { FormChange } from "./form-change";
import { formStep, formSteps } from "./form-step";
import { SHOTS } from "./guide-pictures";
import { rateGuide, rateStep } from "./rate-guide";

const sale = (issueDate: string) => ({ number: `1/${issueDate.slice(5, 7)}`, issueDate, net: gr(1_234_567), buyer: { name: "Client Ltd" } }) as never;
const d = (form: Record<string, string> = {}) => ({ snapshot: "", books: { sales: [sale("2026-12-31")], buys: [] }, settings: { form },
  account: { firm: { tax_id: "525", company_name: "Jan", first_name: "Jan", last_name: "Kowalski" } } }) as never;
const c: FormChange = { filed: "2027-01-01" };

test("the step follows the change: to send, sent, to read, not mailed, done", () => {
  expect(formStep(d(), 2026)).toMatchObject({ state: "todo", action: { label: "Wysłany" } });
  const wait = formStep(d(), 2026, c);
  expect(wait).toMatchObject({ title: "Forma w 2027", state: "info", lines: ["Wniosek o ryczałt od 1 stycznia 2027 wysłany 1 stycznia 2027.", expect.stringContaining("co 15 minut")] });
  expect(wait.action).toBeUndefined();
  expect(wait.copies![0]!.value).toContain("złożyłem w CEIDG 1 stycznia 2027.");
  expect(formStep(d(), 2026, { ...c, read: { id: "1", day: "2027-01-04", subject: "Wniosek" } }))
    .toMatchObject({ state: "todo", due: "2027-02-22", action: { label: "Przyjęty" } });
  expect(formStep(d(), 2026, { ...c, accepted: "2027-01-04", error: "offline" }).lines[1]).toContain("nie wyszedł: offline");
  expect(formStep(d(), 2026, { ...c, accepted: "2027-01-04", told: "2027-01-04" })).toMatchObject({ state: "done" });
});

test("the first invoice's step comes with the change, and is done by an invoice of that year", () => {
  const titles = (s: { title: string }[]) => s.map((x) => x.title);
  expect(titles(formSteps(d(), 2026))).toEqual(["Forma w 2027"]);
  expect(titles(formSteps(d(), 2026, { 2027: c }))).toEqual(["Forma w 2027", "Faktura za styczeń: 12%"]);
  expect(titles(formSteps(d({ 2027: "ryczalt12" }), 2026))).toHaveLength(2);
  expect(titles(formSteps(d({ 2026: "ryczalt12" }), 2026))).toHaveLength(1);
  expect(rateStep([sale("2026-12-31")], 2027)).toMatchObject({ state: "todo", from: "2027-01-25", due: "2027-01-31" });
  expect(rateStep([sale("2027-01-31"), sale("2026-12-31")], 2027)).toMatchObject({ state: "done", lines: [expect.stringContaining("1/01 z 2027-01-31")] });
});

test("the guide: every page has a picture, its photos exist, 12% is ringed, the drawn ones say so", () => {
  const g = rateGuide(2027, sale("2026-12-31"));
  for (const p of g.pages) {
    expect(Boolean(p.shot) !== Boolean(p.mock)).toBe(true);
    if (p.shot) expect(SHOTS[p.shot]).toBeDefined();
    if (p.mock) expect(p.lines.at(-1)).toStartWith("Schemat");
    // The app draws only the label of a "text": a value there would not show.
    expect(p.mock?.parts.filter((x) => x.kind === "text" && x.value) ?? []).toEqual([]);
  }
  const rate = g.pages.find((p) => p.title === "Stawka ryczałtu")!.mock!.parts;
  expect(rate.filter((x) => x.mark)).toEqual([expect.objectContaining({ label: "Stawka ryczałtu", value: "12%" })]);
  expect(rate.find((x) => x.label === "Cena netto")!.value).toBe("12 345,67 zł");
  expect(rateGuide(2027).pages[2]!.mock!.parts.at(-1)!.value).toBe("Twój klient");
});
