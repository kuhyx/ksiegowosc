import { expect, test } from "bun:test";
import { type CzynnyZal, correctionRoute, czynnyZalDraft } from "./czynny-zal";
import { gr } from "./money";

test("each mistake takes its own route", () => {
  expect(correctionRoute("wrong-return").draft).toBe(false);
  expect(correctionRoute("wrong-return").steps.join(" ")).toContain("16a");
  expect(correctionRoute("late-filing").draft).toBe(true);
  expect(correctionRoute("late-payment")).toMatchObject({ draft: false });
  expect(correctionRoute("late-payment").steps.join(" ")).toContain("art. 57");
});

const base: CzynnyZal = {
  place: "Warszawa", date: "2027-02-10", who: ["Jan Testowy", "NIP 0000000000", "ul. Prosta 1"],
  office: "Naczelnik Urzędu Skarbowego Testowo", kind: "late-filing", form: "JPK_V7M", period: "2026-12",
  dueDate: "2027-01-25", fixedOn: "2027-02-09", reason: "choroba",
};

test("late filing: the return, the tax and the interest", () => {
  const d = czynnyZalDraft({ ...base, tax: gr(123456), interest: gr(1050) });
  expect(d).toContain("Warszawa, 2027-02-10");
  expect(d).toContain("nie złożyłem w terminie, który upłynął 2027-01-25, JPK_V7M za okres 2026-12.");
  expect(d).toContain("Dnia 2027-02-09 złożyłem zaległy JPK_V7M za okres 2026-12.");
  expect(d).toContain("należny podatek w kwocie 1234,56 zł.");
  expect(d).toContain("odsetki za zwłokę w kwocie 10,50 zł.");
  expect(d).toContain("Przyczyna: choroba");
  expect(d.endsWith("Jan Testowy\n(podpis)\n")).toBe(true);
});

test("late payment: tax in the first sentence, interest below the threshold, no name", () => {
  const d = czynnyZalDraft({ ...base, kind: "late-payment", form: "PIT-5", tax: gr(5000), interest: gr(0), who: [] });
  expect(d).toContain("podatku wynikającego z PIT-5 za okres 2026-12 w kwocie 50,00 zł.");
  expect(d).toContain("Dnia 2027-02-09 wpłaciłem zaległy podatek.");
  expect(d).not.toContain("należny podatek");
  expect(d).toContain("art. 54 § 1 pkt 5");
  expect(d.endsWith("\n\n(podpis)\n")).toBe(true);
});

test("late payment with no sums given leaves them out", () => {
  const d = czynnyZalDraft({ ...base, kind: "late-payment" });
  expect(d).toContain("za okres 2026-12.\n");
  expect(d).not.toContain("odsetki");
  expect(d).not.toContain("Odsetki");
});
