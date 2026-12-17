import { expect, test } from "bun:test";
import { pit11FromPdfText, pit11FromXml, withJob } from "./pit11";

/* eslint-disable @typescript-eslint/no-explicit-any */

// A made-up PIT-11 (29) as e-Deklaracje XML: a payer firm, you as Podmiot2, boxes as P_<n>.
const pit11Xml = (o: { rok?: number; cel?: string; pesel?: string; boxes?: Record<number, string>; payer?: string; form?: string } = {}) =>
  `<?xml version="1.0"?><Deklaracja xmlns="http://crd.gov.pl/wzor/2023/11/29/13064/"><Naglowek>
<KodFormularza kodSystemowy="${o.form ?? "PIT-11 (29)"}">PIT-11</KodFormularza><CelZlozenia>${o.cel ?? "1"}</CelZlozenia><Rok>${o.rok ?? 2026}</Rok></Naglowek>
<Podmiot1><etd:OsobaNiefizyczna><etd:NIP>5250000000</etd:NIP>${o.payer ?? "<etd:PelnaNazwa>Firma X Sp. z o.o.</etd:PelnaNazwa>"}</etd:OsobaNiefizyczna></Podmiot1>
<Podmiot2><etd:OsobaFizyczna><etd:PESEL>${o.pesel ?? "90010100000"}</etd:PESEL></etd:OsobaFizyczna></Podmiot2>
<PozycjeSzczegolowe>${Object.entries(o.boxes ?? { 58: "20000.00", 59: "4000.00", 60: "16000.00", 61: "1500", 95: "2742.00" })
  .map(([n, v]) => `<P_${n}>${v}</P_${n}>`).join("")}</PozycjeSzczegolowe></Deklaracja>`;

test("the XML: the umowa zlecenie row, the social ZUS, the payer and the year", () => {
  expect(pit11FromXml(pit11Xml())).toEqual({ year: 2026, korekta: false, payer: "Firma X Sp. z o.o.", nip: "5250000000",
    pay: "20000.00", costs: "4000.00", socialZus: "2742.00", advance: "1500.00", free: "0.00" });
});

test("the XML: rows summed; tax-free pay left out of the pay, its advance kept; a korekta; a person as payer", () => {
  const p = pit11FromXml(pit11Xml({ cel: "2", payer: "<etd:ImiePierwsze>Jan</etd:ImiePierwsze><etd:Nazwisko>Nowak</etd:Nazwisko>",
    boxes: { 29: "1000,50", 30: "250", 33: "80", 58: "100", 62: "5000", 65: "10", 90: "x" } }))!;
  expect(p).toMatchObject({ korekta: true, payer: "Jan Nowak", pay: "1100.50", costs: "250.00", advance: "90.00", free: "5000.00", socialZus: "0.00" });
  expect(pit11FromXml(pit11Xml({ payer: "" }))!.payer).toBe("płatnik");
});

test("the XML: another form, no year or someone else's PIT-11 is not read", () => {
  expect(pit11FromXml(pit11Xml({ form: "PIT-37 (31)" }))).toBeUndefined();
  expect(pit11FromXml(pit11Xml().replace("<Rok>2026</Rok>", ""))).toBeUndefined();
  expect(pit11FromXml(pit11Xml(), "90010100000")).toBeDefined();
  expect(pit11FromXml(pit11Xml(), "80010100000")).toBeUndefined();
});

// The PDF as `pdftotext -layout` prints it: each box number over its field, the sum on that line or the next.
const pdf = (korekta = false) => `PIT-11 (29)                     INFORMACJA O PRZYCHODACH Z INNYCH ŹRÓDEŁ
 4. Rok
    2026
 Identyfikator podatkowy NIP płatnika
    5250000000
 Nazwa pełna
    Firma X Sp. z o.o.
 ${korekta ? "2. korekta informacji ☒" : "1. złożenie informacji ☒"}
 Umowa zlecenia        58.                 59.                60.              61.
                       20 000,00           4 000,00           16 000,00        1 500 zł 00 gr
 Składki               95.
                                           2 742,00
 Inne                  90.                 91.
`;

test("the PDF text: the boxes under their numbers, the payer, the NIP, a korekta", () => {
  expect(pit11FromPdfText(pdf())).toEqual({ year: 2026, korekta: false, payer: "Firma X Sp. z o.o.", nip: "5250000000",
    pay: "20000.00", costs: "4000.00", socialZus: "2742.00", advance: "1500.00", free: "0.00" });
  expect(pit11FromPdfText(pdf(true))!.korekta).toBe(true);
  expect(pit11FromPdfText("PIT-11 (29) INFORMACJA O PRZYCHODACH\n 4. Rok 2026\n")!.payer).toBe("płatnik");
  expect(pit11FromPdfText("PIT-37 (31) zeznanie")).toBeUndefined();
  expect(pit11FromPdfText("PIT-11 (29) INFORMACJA O PRZYCHODACH bez roku")).toBeUndefined();
});

test("withJob: added, a later one of the same payer in its place, other keys kept", () => {
  const p: any = pit11FromXml(pit11Xml());
  const one = JSON.parse(withJob("", p, "/d/a.xml"));
  expect(one).toEqual({ jobs: { 2026: [{ payer: "Firma X Sp. z o.o.", nip: "5250000000", pay: "20000.00", costs: "4000.00",
    socialZus: "2742.00", advance: "1500.00", file: "/d/a.xml" }] } });
  const two = withJob(JSON.stringify({ pesel: "1", jobs: { 2026: [{ payer: "Y" }, ...one.jobs[2026]] } }), { ...p, korekta: true, pay: "1.00" }, "/d/b.xml");
  expect(JSON.parse(two)).toEqual({ pesel: "1", jobs: { 2026: [{ payer: "Y" }, { ...one.jobs[2026][0], pay: "1.00", korekta: true, file: "/d/b.xml" }] } });
  const byName = JSON.parse(withJob(two, { ...p, nip: "", payer: "Y", pay: "2.00" }, "/d/c.xml"));
  expect(byName.jobs[2026][0]).toMatchObject({ payer: "Y", pay: "2.00" });
});
