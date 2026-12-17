import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CEIDG_API, ceidgForm, ceidgNow, looksLikeJwt, pkdDots, readCeidgToken, saveCeidgToken } from "./ceidg";

/* eslint-disable @typescript-eslint/no-explicit-any */

// The parts of a CEIDG-1 (wniosek_ceidg.xml, as the provider keeps it) the year-end list reads. Made-up e-mail.
const CEIDG1 = (main = "6210B", more = "<Pozostaly>6220Z</Pozostaly>", ade = 'UtworzenieAktualizacjaDanych="1"') =>
  `<?xml version="1.0"?><Wniosek xmlns:meta="m"><DataZlozeniaWniosku typDaty="zdarzenia"><meta:Czas>2026-05-25</meta:Czas>
</DataZlozeniaWniosku><RodzajeDzialalnosciGospodarczej><Przewazajacy>${main}</Przewazajacy>${more}</RodzajeDzialalnosciGospodarczej>
<AdresDoEDoreczen Regulamin="1" ${ade}><Email>jan@example.com</Email><NiepublicznyDostawca dodanie="0">
<AdresDoEDoreczenNiepublicznegoDostawcy /></NiepublicznyDostawca></AdresDoEDoreczen></Wniosek>`;

function manualWith(xml?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "manual-"));
  if (xml !== undefined) {
    mkdirSync(join(dir, "Załączniki z CEiDG"));
    writeFileSync(join(dir, "Załączniki z CEiDG", "wniosek_ceidg.xml"), xml);
  }
  return dir;
}

test("pkdDots writes the code with dots; anything else as it came", () => {
  expect(pkdDots("6210B")).toBe("62.10.B");
  expect(pkdDots("62.10.b")).toBe("62.10.B");
  expect(pkdDots("90099")).toBe("90099");
});

test("ceidgForm reads the PKD and the e-Doręczenia ask of the CEIDG-1", () => {
  expect(ceidgForm(manualWith(CEIDG1()))).toEqual({
    date: "2026-05-25", pkd: "62.10.B", others: ["62.20.Z"], adeAsked: true, adeEmail: "jan@example.com", adeOwn: "",
  });
  expect(ceidgForm(manualWith(CEIDG1("6210B", "", "")))).toMatchObject({ others: [], adeAsked: false });
  expect(ceidgForm(manualWith("<Wniosek/>"))).toBeNull();
  expect(ceidgForm(manualWith())).toBeNull();
});

test("the CEIDG key: kept 600, read back; none is null; a JWT has three parts", () => {
  const dir = mkdtempSync(join(tmpdir(), "conf-"));
  expect(readCeidgToken(dir)).toBeNull();
  saveCeidgToken(dir, " a.b.c ");
  expect(readCeidgToken(dir)).toBe("a.b.c");
  expect(statSync(join(dir, "ceidg-token")).mode & 0o777).toBe(0o600);
  expect(looksLikeJwt("eyJ.x-y.z_1")).toBe(true);
  expect(looksLikeJwt("abc")).toBe(false);
});

const answer = (status: number, body?: unknown): typeof fetch =>
  (async (url: string, init: any) => {
    expect(url).toBe(`${CEIDG_API}?nip=5250000000`);
    expect(init.headers.Authorization).toBe("Bearer t.o.k");
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  }) as any;

test("ceidgNow: the active entry's PKD, PKD year, other codes and e-Doręczenia address", async () => {
  const firma = [
    { status: "WYKRESLONY", pkdGlowny: { kod: "6201Z" } },
    { status: "AKTYWNY", rokPkd: 2025, pkdGlowny: { kod: "6210B" }, pkd: [{ kod: "6210B" }, { kod: "6220Z" }, {}],
      adresDoreczenElektronicznych: "AE:PL-12345-67890-ABCDE-12" },
  ];
  expect(await ceidgNow("5250000000", "t.o.k", answer(200, { firma }))).toEqual({
    pkd: "62.10.B", pkdYear: "2025", status: "AKTYWNY", others: ["62.20.Z"], ade: "AE:PL-12345-67890-ABCDE-12",
  });
  const old = await ceidgNow("5250000000", "t.o.k", answer(200, { firma: [{ rokPkd: "2007", pkdGlowny: { kod: "6201Z" },
    adresDoreczenElektronicznych: { adres: "AE:PL-1" } }] }));
  expect(old).toEqual({ pkd: "62.01.Z", pkdYear: "2007", status: "", others: [], ade: "AE:PL-1" });
  expect((await ceidgNow("5250000000", "t.o.k", answer(200, { firma: [{ adresDoreczenElektronicznych: { adresDoDoreczen: "AE:2" } }] })))!.ade)
    .toBe("AE:2");
  expect((await ceidgNow("5250000000", "t.o.k", answer(200, { firma: [{}] })))!.ade).toBe("");
  expect(await ceidgNow("5250000000", "t.o.k", answer(200, {}))).toBeNull();
  expect(await ceidgNow("5250000000", "t.o.k", answer(204))).toBeNull();
  expect(await ceidgNow("5250000000", "t.o.k", answer(404))).toBeNull();
  await expect(ceidgNow("5250000000", "t.o.k", answer(401))).rejects.toThrow("CEIDG 401");
});
