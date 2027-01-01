import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { buildFa3, type Fa3Invoice } from "@ksiegowosc/xml";
import { invoiceQrLink, qrLabel } from "@ksiegowosc/xml/ksef-qr";
import { invoiceHtml, plMoney, printers, qrSvg, renderPdf } from "./pdf";

const inv: Fa3Invoice = {
  generatedAt: "2026-12-31T10:00:00Z", systemInfo: "ksiegowosc",
  seller: { nip: "2222222222", name: "Jan Testowy", country: "PL", addressL1: "ul. Testowa 1, 00-000 Miasto" },
  buyer: { name: "Example Client Ltd <&>", country: "GB", addressL1: "1 Main St, London" }, currency: "PLN",
  issueDate: "2026-12-31", number: "1/12/2026", saleDate: "2026-12-31",
  lines: [{ name: "Usługi", unit: "szt.", quantity: 1, unitNet: gr(1_000_000), net: gr(1_000_000), rate: "np I" }],
  reverseCharge: true, notes: [], payment: { due: "2027-01-14", form: 6, account: "00000000000000000000000000", bankName: "Bank Testowy" },
};

test("Polish money format", () => {
  expect(plMoney(gr(1_000_000))).toBe("10 000,00");
  expect(plMoney(gr(5))).toBe("0,05");
  expect(plMoney(gr(123456789))).toBe("1 234 567,89");
});

test("the HTML lists each note and says when a paid invoice was paid", () => {
  const html = invoiceHtml({ ...inv, notes: [{ key: "Uwagi", value: "a <b>" }], payment: { ...inv.payment, paidOn: "2027-01-02" } },
    { link: "https://example.com/q", label: "OFFLINE", svg: "<svg/>" }).replace(/\u00a0/g, " ");
  expect(html).toContain("Notes: a &lt;b&gt;</div>");
  expect(html).toContain("Notes: Odwrotne obciążenie / Reverse charge"); // P_18 says so, though no note did
  expect(html).toContain("Paid on: <b>2027-01-02</b>");
  expect(html).toContain("Paid: 10 000,00 PLN<br>Outstanding: 0,00 PLN");
  expect(html).not.toContain("Due date");
  expect(html).not.toContain("PREVIEW");
  expect(html).not.toContain("Phone number");
  const p = invoiceHtml({ ...inv, buyer: { ...inv.buyer, country: "", nip: "X1" }, lines: [{ ...inv.lines[0]!, unit: "kg" }],
    notes: [{ key: "Uwagi", value: "Reverse charge" }] }, { link: "l", label: "OFFLINE", svg: "" }, { phone: "123", preview: true });
  for (const t of ["PREVIEW<br>PODGLĄD", "Phone number: 123", "<td>kg</td>", "London, <br>VAT Code: X1", "Due date: <b>2027-01-14</b>"]) expect(p).toContain(t);
  expect(p.match(/Notes:/g)!.length).toBe(1);
});

const haveTools = !!Bun.which("qrencode") && printers().length > 0 && !!Bun.which("pdftotext");

test.skipIf(!haveTools)("the PDF holds the invoice facts, the QR code and its label", () => {
  const link = invoiceQrLink(inv.seller.nip, inv.issueDate, buildFa3(inv));
  const html = invoiceHtml(inv, { link, label: qrLabel(undefined), svg: qrSvg(link) });
  expect(html).toContain("Example Client Ltd &lt;&amp;&gt;");
  expect(html).toContain("<svg");
  const dir = mkdtempSync(join(tmpdir(), "pdf-test-"));
  try {
    const out = join(dir, "f.pdf");
    renderPdf(html, out);
    expect(existsSync(out)).toBe(true);
    const text = Bun.spawnSync(["pdftotext", "-layout", out, "-"]).stdout.toString();
    for (const s of ["Invoice", "No 1/12/2026", "Date of issue", "Odwrotne obciążenie", "OFFLINE", "2222222222", "Due date: 2027-01-14",
      "United Kingdom", "pcs", "Ten thousand PLN 0/100"])
      expect(text).toContain(s);
    expect(text.replace(/\s/g, "")).toContain("10000,00");
    const zbar = Bun.which("zbarimg"), magick = Bun.which("magick");
    if (zbar && magick) { // read the QR back from the page
      Bun.spawnSync([magick, "-density", "200", `${out}[0]`, join(dir, "p.png")]);
      expect(Bun.spawnSync([zbar, "-q", "--raw", join(dir, "p.png")]).stdout.toString().trim()).toBe(link);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

test("a browser that does not start hands the PDF to the next one", () => {
  const dir = mkdtempSync(join(tmpdir(), "pdf-test-"));
  try {
    const script = (name: string, body: string) => {
      writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      return join(dir, name);
    };
    const broken = script("broken", "echo 'no library' >&2; exit 127");
    const works = script("works", 'for a; do case $a in --print-to-pdf=*) echo pdf >"${a#*=}";; esac; done');
    const out = join(dir, "f.pdf");
    renderPdf("<p>", out, [broken, works]);
    expect(existsSync(out)).toBe(true);
    expect(() => renderPdf("<p>", out, [broken])).toThrow("broken failed (exit 127): no library");
    expect(() => renderPdf("<p>", out, [])).toThrow("chromium is missing");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
