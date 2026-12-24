import { expect, test } from "bun:test";
import { ksefUpoHtml } from "./ksef-upo-pdf";

const UPO = `<Potwierdzenie><NazwaPodmiotuPrzyjmujacego>Ministerstwo Finansów - środowisko testowe</NazwaPodmiotuPrzyjmujacego>
<NumerReferencyjnySesji>20260102-SO-1</NumerReferencyjnySesji><Uwierzytelnienie><IdKontekstu><Nip>1111111111</Nip></IdKontekstu></Uwierzytelnienie>
<Dokument><NipSprzedawcy>1111111111</NipSprzedawcy><NumerKSeFDokumentu>1111111111-20260102-AB</NumerKSeFDokumentu>
<NumerFaktury>1/01/2026</NumerFaktury><DataWystawieniaFaktury>2026-01-02</DataWystawieniaFaktury>
<DataPrzeslaniaDokumentu>2026-01-02T10:00:00Z</DataPrzeslaniaDokumentu><SkrotDokumentu>h&lt;=</SkrotDokumentu></Dokument>
<KodFormularza>FA (3)</KodFormularza></Potwierdzenie>`;

test("the print: who took it, the session, the invoice, the dates, the hash", () => {
  const h = ksefUpoHtml(UPO);
  for (const s of ["FAKTURY W KSeF", "środowisko testowe", "20260102-SO-1", "Numer KSeF:</dt><dd>1111111111-20260102-AB",
    "Numer faktury:</dt><dd>1/01/2026", "Data wystawienia:</dt><dd>2026-01-02", "Data nadania numeru KSeF:</dt><dd></dd>",
    "h&amp;lt;=", "FA (3)"]) expect(h).toContain(s);
});
