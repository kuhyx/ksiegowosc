// The demo's made-up books (demo.ts): a whole HOME in a temp folder with the real files' shapes, so the real server
// code runs on it. Every name, number and sum is invented, and plainly so: NIP, PESEL and account numbers are all ones
// but the check digits (so the checks pass), a firm called "Firma Demo", one client abroad. All costs are in PLN, so nothing asks the NBP for a rate. Nothing here is ours.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { addMonths, kpirMonths, kpirRows } from "@ksiegowosc/domain";
import { zusByForm } from "@ksiegowosc/provider-export/pit28-dry";
import { dueRows } from "@ksiegowosc/provider-export/due";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { buildFa3 } from "@ksiegowosc/xml";
import { loadSettings } from "@ksiegowosc/provider-export/snapshot";
import { purchaseFromProvider, saleFromProvider } from "@ksiegowosc/provider-export/to-domain";

export const DEMO_NIP = "1111111111", DEMO_PESEL = "11111111116";
const mod97 = (s: string) => [...s].reduce((r, c) => (r * 10 + Number(c)) % 97, 0);
const nrb = (bban: string) => String(98 - mod97(bban + "252100")).padStart(2, "0") + bban;
const ZUS_ACCOUNT = nrb("1".repeat(24)); // the same in tax.json and the provider, as it should be

/** A one-page PDF with these lines (Helvetica, Latin letters only): poppler reads it, so the app shows it. */
export function demoPdf(lines: string[]): Buffer {
  const text = lines.map((l, i) => `BT /F1 14 Tf 60 ${780 - i * 24} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, "latin1");
}

const put = (file: string, data: unknown) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2));
};
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
const plusDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/** The months from the firm's start up to the last whole month before `today`, as [year, month]. */
export function demoMonths(start: string, today: string): [number, number][] {
  const out: [number, number][] = [];
  let y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  const endY = Number(today.slice(0, 4)), endM = Number(today.slice(5, 7));
  while (y < endY || (y === endY && m < endM)) {
    out.push([y, m]);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Fills `home` with the demo's books as of `today` (YYYY-MM-DD); returns the snapshot's folder. */
export function makeDemoHome(home: string, today: string): string {
  const share = join(home, ".local/share/ksiegowosc"), cfg = join(home, ".config/ksiegowosc");
  // Nine months of books, none before 2026 (the first year the ZUS tables hold).
  const back = demoMonths("2026-01-01", today).slice(-9)[0] ?? [2026, 1];
  const start = `${back[0]}-${pad(back[1])}-01`;
  const months = demoMonths(start, today), last = months.at(-1)!;
  const snap = join(share, "provider", `${today}T06-00-00`), run = join(share, "provider-archive", `${today}T06-00-00`);
  const isLast = (y: number, m: number) => y === last[0] && m === last[1];

  put(join(cfg, "tax.json"), {
    firmStart: start, pesel: DEMO_PESEL, zusAccount: ZUS_ACCOUNT, taxOffice: "0202",
    taxOfficeName: "Urzędu Skarbowego w Bolesławcu", pit11From: {}, cut: {}, jobs: {}, sickness: false,
  });
  put(join(snap, "account.json"), {
    firm: { tax_id: DEMO_NIP, ownerFirst: "Jan", ownerLast: "Kowalski", city: "Miasto", street: "ul. Testowa 1", postal_code: "00-000" },
    taxSetup: {
      zus: { value: "startRelief" }, zusAccountNo: ZUS_ACCOUNT,
      formHistory: [{ fromDay: start, value: "regular", label: "Skala podatkowa" }],
    },
  });

  // The rate: 10,000 zł a month, 11,000 from the fifth month (the contract below says the same).
  const raise = months[4] ?? last, rate = (i: number) => (i < 4 ? 10000 : 11000);
  put(join(cfg, "contract.json"), { client: "Example Client Ltd", paymentDays: 14, rates: [
    { from: start.slice(0, 7), net: "10000,00", source: "umowa demo" }, { from: `${raise[0]}-${pad(raise[1])}`, net: "11000,00", source: "aneks demo" }] });
  const seller = { nip: DEMO_NIP, name: "Firma Demo Jan Kowalski", country: "PL", addressL1: "ul. Testowa 1, 00-000 Miasto" };
  put(join(cfg, "company.json"), seller);

  const invoices = months.map(([y, m], i) => {
    const day = lastDay(y, m), paid = !isLast(y, m);
    put(join(run, "pdf/invoices", `${i + 1}_${pad(m)}_${y}.pdf`),
      demoPdf([`Faktura ${i + 1}/${pad(m)}/${y} (DEMO)`, "Firma Demo -> Example Client Ltd", `Netto ${rate(i)},00 PLN`, "Dane zmyslone"]));
    const net = rate(i) * 100, inv = {
      number: `${i + 1}/${pad(m)}/${y}`, invoice_date: day, sale_date: day, payment_date: plusDays(day, 14),
      paid_date: paid ? plusDays(day, 10) : null, status: paid ? "paid" : "sent", currency: "PLN", netSum: net, vatSum: 0,
      services: [{ name: "Usługi programistyczne", vatMark: "np", unit: "usł.", quantity: 1, unitNet: net, netSum: net }],
      buyerFirm: "Example Client Ltd", buyerCountry: "GB", buyerTaxNo: "GB111111111", buyerStreet: "Main St",
      buyerHouse: "1", buyerZip: "EC1A 1AA", buyerCity: "London",
      bank_account: nrb("1".repeat(24)), bank_name: "Bank Demo",
    };
    // The provider's KSeF copy: the same XML our code builds, so the FA(3) check agrees.
    const xml = buildFa3(fa3FromProvider(inv, seller, `${day}T12:00:00Z`));
    put(join(snap, "ksef-xml", `${inv.number.replace(/[^\w.-]+/g, "_")}.xml`), xml);
    put(join(run, "ksef/incomes", `${inv.number.replace(/\//g, "_")}.xml`), xml);
    return inv;
  });
  put(join(snap, "invoices.json"), invoices);
  put(join(snap, "invoices-full.json"), invoices);
  put(join(snap, "corrections.json"), []);

  const costs: Record<string, unknown>[] = [];
  months.forEach(([y, m], i) => {
    const day = `${y}-${pad(m)}-05`;
    for (const [seller, net, cat] of [["Biuro Rachunkowe Demo", 10000, "services"], ["Telefonia Demo", 10000, "phone"]] as const) {
      const number = `${seller.slice(0, 2).toUpperCase()}/${i + 1}/${y}`;
      costs.push({ number, issue_date: day, received_date: day, currency: "PLN", netSum: net, vatSum: Math.round(net * 0.23),
        vendorName: seller, vendorTaxNo: DEMO_NIP, source: "manual", category: cat });
      put(join(run, "costs", `${day}_${number.replace(/\//g, "_")}`, "faktura.pdf"), demoPdf([`Faktura kosztowa ${number} (DEMO)`, seller]));
      put(join(run, "costs", `${day}_${number.replace(/\//g, "_")}`, "cost.json"), "{}");
    }
  });
  costs.push({ number: "SK/1/DEMO", issue_date: `${start.slice(0, 8)}20`, received_date: `${start.slice(0, 8)}20`, currency: "PLN", netSum: 100000,
    vatSum: 23000, vendorName: "Sklep Komputerowy Demo", vendorTaxNo: DEMO_NIP, source: "manual", category: "equipment" });
  put(join(snap, "costs.json"), costs);

  // The provider's own sums: what our code works out, so the demo's Kontrola shows both sides the same (like a good month).
  const books = { sales: invoices.map(saleFromProvider), buys: costs.map((c) => purchaseFromProvider(c, {})) };
  const settings = loadSettings(join(cfg, "tax.json"), snap), none = { saf: [], pit: [], zus: [] };
  const periods = months.map(([y, m]) => `${y}-${pad(m)}`);
  const kp = kpirMonths(kpirRows(books.sales, books.buys), periods);
  const sums = (p: string) => dueRows(books, none, settings, `${addMonths(p, 1)}-01`, 62).filter((r) => r.period === p);
  const sum = (p: string, kind: string) => sums(p).find((r) => r.kind === kind)?.amount ?? 0;
  const state = (p: string) => (p === periods.at(-1) ? "unpaid" : "paid");
  put(join(snap, "books.json"), kp.map((k) => ({ period: `${k.period}-01`, incomeSum: k.income, costSum: k.costs })));
  put(join(snap, "jpk_files.json"), periods.map((p) => ({ period: `${p}-01`, taxDue: sum(p, "JPK_V7M"), status: state(p),
    sentState: state(p) === "paid" ? "sent" : "draft" })));
  put(join(snap, "pit_rows.json"), periods.map((p) => ({ period: `${p}-01`, payableSum: sum(p, "PIT-5"), status: state(p) })));
  const zus = zusByForm(kp, settings);
  put(join(snap, "zus_rows.json"), periods.map((p, i) => ({ period: `${p}-01`, totalSum: sum(p, "ZUS"),
    socialSum: zus[i]!.social - zus[i]!.labourFund, healthSum: zus[i]!.health, fundSum: zus[i]!.labourFund,
    status: state(p) })));

  for (const [y, m] of months.slice(-6)) put(join(run, "kpir", `kpir-${y}-${pad(m)}.pdf`), demoPdf([`KPiR ${y}-${pad(m)} (DEMO)`]));
  put(join(share, "documents", "umowa-demo.pdf"), demoPdf(["Umowa B2B (DEMO)", "Firma Demo i Example Client Ltd", "Dane zmyslone"]));
  put(join(share, "documents", "notatka.txt"), "Notatka demo: dane zmyślone.\n");
  put(join(share, "provider-manual", "UPO", `upo-jpk-${last[0]}-${pad(last[1])}.pdf`), demoPdf(["UPO (DEMO)", "Urzedowe Poswiadczenie Odbioru - zmyslone"]));
  put(join(share, "dra", `${last[0]}-${pad(last[1])}.xml`), `<?xml version="1.0"?>\n<KEDU><Uwaga>DEMO</Uwaga></KEDU>\n`);
  put(join(share, "bank", "ops.json"), { account: "", ops: [
    { id: "demo-1", date: `${last[0]}-${pad(last[1])}-10`, kind: "PRZELEW WYCHODZĄCY", title: "ZUS (demo)", party: "ZUS",
      account: "", amount: -50000, currency: "PLN", balance: 1_000_000 },
    { id: "demo-2", date: `${last[0]}-${pad(last[1])}-25`, kind: "PRZELEW PRZYCHODZĄCY", title: "Faktura (demo)",
      party: "Example Client Ltd", account: "", amount: 1_100_000, currency: "PLN", balance: 2_100_000 },
  ] });
  return snap;
}
