// A made-up domestic cost invoice (23 % VAT) between two fake firms, for the KSeF TEST host only.
// Our own buildFa3 only issues np invoices (what the firm sells); this one plays the role of a
// Polish supplier billing us, so the cost download (ksef-costs.ts) has something real to fetch.
import { type Grosze, add, mulDiv } from "@ksiegowosc/domain";
import { NS, amount } from "./fa3";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface FakeCost { sellerNip: string; buyerNip: string; number: string; day: string; net: Grosze; generatedAt: string }

export function buildFakeCostFa3(c: FakeCost): string {
  const vat = mulDiv(c.net, 23, 100), gross = add(c.net, vat);
  const t = (name: string, body: string) => `<tns:${name}>${body}</tns:${name}>`;
  const party = (nip: string, name: string, extra = "") => t("DaneIdentyfikacyjne", t("NIP", nip) + t("Nazwa", esc(name))) +
    t("Adres", t("KodKraju", "PL") + t("AdresL1", "ul. Testowa 2, 00-001 Warszawa")) + extra;
  const body = [
    `<tns:Naglowek><tns:KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</tns:KodFormularza>`,
    t("WariantFormularza", "3"), t("DataWytworzeniaFa", c.generatedAt), t("SystemInfo", "ksiegowosc-test"), `</tns:Naglowek>`,
    t("Podmiot1", party(c.sellerNip, "Dostawca Testowy sp. z o.o. (fikcyjny)")),
    t("Podmiot2", party(c.buyerNip, "Jan Testowy (fikcyjny)", t("JST", "2") + t("GV", "2"))),
    t("Fa", [
      t("KodWaluty", "PLN"), t("P_1", c.day), t("P_2", esc(c.number)), t("P_6", c.day),
      t("P_13_1", amount(c.net)), t("P_14_1", amount(vat)), t("P_15", amount(gross)),
      t("Adnotacje", t("P_16", "2") + t("P_17", "2") + t("P_18", "2") + t("P_18A", "2") +
        t("Zwolnienie", t("P_19N", "1")) + t("NoweSrodkiTransportu", t("P_22N", "1")) + t("P_23", "2") +
        t("PMarzy", t("P_PMarzyN", "1"))),
      t("RodzajFaktury", "VAT"),
      t("FaWiersz", t("NrWierszaFa", "1") + t("P_7", "Usługa testowa (fikcyjna)") + t("P_8A", "szt.") +
        t("P_8B", "1") + t("P_9A", amount(c.net)) + t("P_11", amount(c.net)) + t("P_12", "23")),
      t("Platnosc", t("TerminPlatnosci", t("Termin", c.day)) + t("FormaPlatnosci", "6")),
    ].join("")),
  ].join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Faktura xmlns="${NS}" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:tns="${NS}" xsi:schemaLocation="${NS}">${body}</Faktura>`;
}
