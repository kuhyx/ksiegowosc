import { expect, test } from "bun:test";
import { upoFields, upoHtml } from "./upo-pdf";

const UPO = `<?xml version="1.0"?><ds:Signature xmlns:ds="x"><ds:DigestValue>zzz</ds:DigestValue><ds:Object><Potwierdzenie>
<NazwaPodmiotuPrzyjmujacego>Ministerstwo Finansów</NazwaPodmiotuPrzyjmujacego><NumerReferencyjny>abc</NumerReferencyjny>
<SkrotDokumentu>[h=]</SkrotDokumentu><SkrotZlozonejStruktury>s1</SkrotZlozonejStruktury>
<NazwaStrukturyLogicznej>Schemat_JPK_V7M(3)_v1-0E.xsd</NazwaStrukturyLogicznej><DataWplyniecia>2026-01-02T10:00:00+01:00</DataWplyniecia>
<CelZlozenia>1</CelZlozenia><RokCD>2026</RokCD><MiesiacCD>11</MiesiacCD><RokCE>2026</RokCE><MiesiacCE>10</MiesiacCE>
<StempelCzasu>MjA=</StempelCzasu><Dokument><NIP1>2222222222</NIP1><KodUrzedu>0202</KodUrzedu><KodFormularza kodSystemowy="x">JPK_V7M (3)</KodFormularza>
<Przyjeto>true</Przyjeto></Dokument></Potwierdzenie></ds:Object></ds:Signature>`;

test("the fields, not the seal's", () => {
  const f = upoFields(UPO);
  expect(f.NumerReferencyjny).toBe("abc");
  expect(f.KodFormularza).toBe("JPK_V7M (3)");
  expect(f.DigestValue).toBeUndefined();
});

test("the print: the MF's sections and words", () => {
  const h = upoHtml(UPO);
  for (const s of ["URZĘDOWE POŚWIADCZENIE ODBIORU", "A. NAZWA PEŁNA PODMIOTU", "Ministerstwo Finansów", "Identyfikator dokumentu:",
    "abc", "NIP 2222222222", "złożenie po raz pierwszy dokumentu za dany okres", "Część deklaracyjna: 11/2026",
    "Część ewidencyjna: 10/2026", "Przyjęto:</dt><dd>tak", "Schemat_JPK_V7M(3)_v1-0E.xsd"]) expect(h).toContain(s);
});

test("a fix, an odd purpose, a refusal, missing parts", () => {
  expect(upoHtml("<CelZlozenia>2</CelZlozenia>")).toContain("korekta dokumentu");
  const h = upoHtml("<CelZlozenia>9</CelZlozenia><Przyjeto>false</Przyjeto><NIP1>a&lt;b</NIP1>");
  expect(h).toContain("Cel złożenia:</dt><dd>9");
  expect(h).toContain("Przyjęto:</dt><dd>nie");
  expect(h).toContain("Część deklaracyjna: <br>");
  expect(upoHtml("")).toContain("Cel złożenia:</dt><dd></dd>");
});
