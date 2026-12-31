// A made-up private folder: what of it counts as real, and what is anybody's.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { addPhrase, emptyLive, pdftotext, readLive, type Live } from "./live";
import { liveIn, mask, parseKnown, scan } from "./scan";

const home = mkdtempSync(join(tmpdir(), "privacy-live-"));
afterAll(() => rmSync(home, { recursive: true }));
const put = (path: string, body: unknown) => {
  mkdirSync(dirname(join(home, path)), { recursive: true });
  writeFileSync(join(home, path), typeof body === "string" ? body : JSON.stringify(body));
};
const C = ".config/ksiegowosc/", D = ".local/share/ksiegowosc/";
const hits = (text: string, live: Live) => liveIn(text, live).map(([kind, value]) => `${kind} ${value}`);

test("no private folder: nobody can say what is real", async () => {
  expect(await readLive(home)).toBeUndefined();
});

test("readLive takes numbers, sums, names, ids, moments and the owner's days; and leaves what is anybody's", async () => {
  put(`${C}company.json`, { name: "Ewa Próbna", last_name: "Próbna", nip: "9876543219", firmStart: "2025-04-17", from: "2025-05-01", address: "ul. Zmyślona 7", country: "Utopia Wielka" });
  put(`${C}private-values.txt`, "Sekretne Słowo\nabc\n");
  put(`${C}tax.json`, { pitIncome: { "2025": 45_678.9 }, big: 5_123_456_780_12, dummy: 2_000_000_000 });
  put(`${C}merchants.json`, [["delivery", "BUDKAZUPKA|\\bPAN\\s?KLOPS\\b", "*"], ["other"]]);
  put(`${C}provider.json`, { menus: { cancelTitle: "Zamknij Konto Wymysłów" }, fields: { zmyslone_pole_77aa88bb99cc: "clientName Firma Nasza" }, oldFiles: { "1231231234.json": "9988776655.json" } });
  put(`${C}token`, "zz99yy88xx77ww66\n");
  put(`${C}bad.json`, "{ half 8765432109");
  put(`${D}bank/ops.json`, { "abc:Kiosk Testowy Osiedle": [{ title: "Przelew", party: "ACME Zmyślona Sp. z o.o.", amount: -81_234, date: "2026-03-03" }],
    "98765432101": { at: "2026-03-04T11:22:33Z", mail: "ewa@probna.pl" } });
  put(`${D}provider/x.xml`, `<a:Nazwa typ="1">Hurtownia Wymyślona</a:Nazwa><P_11>7 654,32</P_11>`);
  put(`${D}documents/Umowa Najmu Pałac.pdf`, "x");
  put(`${D}documents/photo.png`, "x");
  put(`${D}guides/guide.txt`, "8888877777");
  put("more/list.csv", "7654321098;Biedny Sklep\n");
  put(`${C}privacy.json`, { roots: ["more", "missing"], public: ["Hurtownia Wymyślona", "765432"] });
  const live = (await readLive(home, async () => "Razem 4 321,09 zł"))!;
  expect(hits("nip 987-654-32-19, 8765432109, 7654321098, 98765432101, konto 5123456780 12", live))
    .toEqual(["number 9876543219", "number 8765432109", "number 7654321098", "number 98765432101", "number 512345678012"]);
  expect(hits("45 678,90; 812,34; gr(4_321_09); 81234", live)).toEqual(["amount 4567890", "amount 81234", "amount 432109", "amount 81234"]);
  expect(hits("Probna; ul. Zmyslona 7; ACME zmyslona; kiosk TESTOWY osiedle; umowa_najmu_palac", live))
    .toEqual(["name probna", "name zmyslona 7", "name acme zmyslona", "name kiosk testowy osiedle", "name umowa najmu palac"]);
  expect(hits("zz99yy88xx77ww66 ewa@probna.pl 2026-03-04 11:22:33", live)).toEqual(["email ewa@probna.pl", "id zz99yy88xx77ww66", "time 2026-03-04T11:22:33", "name ewa probna", "name probna"]);
  expect(hits("17.04.2025, 17 kwietnia 2025; SEKRETNE SLOWO", live)).toEqual(["private list 17.04.2025", "private list 17 kwietnia 2025", "private list sekretne slowo"]);
  // provider.json: its own names count, the names this repo gives them do not.
  expect(hits("zamknij konto wymyslow 9988776655; clientName Firma Nasza, 1231231234.json", live)).toEqual(["number 9988776655", "name zamknij konto wymyslow"]);
  expect(hits("BudkaZupka, pan_klops", live)).toEqual(["name budkazupka", "name pan klops"]);
  // Not real: a guide's number, a round sum, a first of the month, a dummy, a one-word title, a country, public things.
  expect(hits("8888877777 2000000000 100,00 2025-05-01 przelew utopia wielka Hurtownia Wymyslona 7654,32 abc", live)).toEqual([]);
});

test("a real number glued to other digits is found; a name of office words is anybody's", () => {
  const live = emptyLive();
  live.sets.number.add("987654321");
  live.sets.number.add("9876543219");
  expect(hits("12 987 654 321 44", live)).toEqual(["number 987654321"]);
  expect(hits("9876543219 987654321", live)).toEqual(["number 9876543219", "number 987654321", "number 987654321"]);
  for (const name of ["ZUS za listopad 2026", "Zaloguj się", "Urząd Skarbowy", "ab 1",
    "spis-z-natury-2026-12-31-podpisany"]) addPhrase(live, name, "title"); // the last: the name this app gives the signed count
  addPhrase(live, "Kiosk Osiedlowy", "title");
  addPhrase(live, "Kiosk Osiedlowy", "title");
  expect([...live.phrases]).toEqual([["kiosk", [["kiosk", "osiedlowy"]]]]);
});

test("scan: a real value counts even when known.txt lists it, an invented one passes when listed", () => {
  const live = emptyLive();
  live.sets.number.add("987654321012");
  const known = parseKnown("# a remark\n\nnumber 987654321012\namount 1234\n");
  expect([...known]).toEqual(["number 987654321012", "amount 1234"]);
  const text = "a\nb 987654321012 987654321012\npaid 12,3" + "4 and 12,3" + "5";
  expect(scan("x.ts", text, live, known)).toEqual([
    { where: "x.ts:2", kind: "number", live: true, shown: "9…2 (12)", value: "987654321012" },
    { where: "x.ts:3", kind: "amount", live: false, shown: "…", value: "1235" }]);
  expect(scan("x.ts", text, undefined, known)).toHaveLength(1);
  expect(mask("abcde")).toBe("a…e (5)");
});

test("pdftotext gives the text of a PDF, nothing for a file that is none", async () => {
  put("none.pdf", "not a pdf");
  expect(await pdftotext(join(home, "none.pdf"))).toBe("");
});
