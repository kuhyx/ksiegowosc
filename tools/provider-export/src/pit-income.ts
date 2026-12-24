// The przychód on your PIT return, the sum the MF gate takes as proof of who you are (docs/jpk-year.md): a send in
// year Y signs with the return for Y - 2, "0" if you filed none; your own figure, not summed with a spouse's; a
// korekta's figure once you corrected. Read from the return you download from e-Urząd Skarbowy (XML or PDF).
// Boxes from the MF schemas (crd.gov.pl/wzor/2025/10/03/13898, 2025/09/24/13871 and their 2026 issues): the RAZEM
// row of your income table; PIT-37 box 50/51 when all of it was tax-free under a relief (ulga dla młodych...).

/** Form code (as in kodSystemowy) -> boxes: [taxpayer, spouse], then the tax-free RAZEM [taxpayer, spouse]. */
export const PIT_BOXES: Record<string, { own: [number, number]; free?: [number, number] }> = {
  "PIT-37 (31)": { own: [85, 122], free: [50, 51] },
  "PIT-36 (32)": { own: [135, 197] },
};

export interface PitIncome { form: string; year: number; korekta: boolean; spouse: boolean; box: number; amount: string }

const tag = (xml: string, name: string) => xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)<`))?.[1]?.trim();
const digits = (s: string | undefined) => (s ?? "").replace(/\D/g, "");

/** "12 345,67" or "12345.67" -> "12345.67"; undefined if no sum. */
export function plainAmount(s: string | undefined): string | undefined {
  const t = (s ?? "").replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  const [zl, gr = ""] = t.split(".");
  return `${BigInt(zl!)}.${gr.padEnd(2, "0")}`;
}

function pick(form: string, year: number, korekta: boolean, spouse: boolean, box: (n: number) => string | undefined): PitIncome {
  const b = PIT_BOXES[form];
  if (!b) throw new Error(`no box map for ${form}: type the przychód by hand (ksiegowosc pit-income ${year} AMOUNT)`);
  const i = spouse ? 1 : 0;
  const own = plainAmount(box(b.own[i]!));
  if (own !== undefined && own !== "0.00") return { form, year, korekta, spouse, box: b.own[i]!, amount: own };
  const free = b.free ? plainAmount(box(b.free[i]!)) : undefined;
  if (free !== undefined) return { form, year, korekta, spouse, box: b.free![i]!, amount: free };
  return { form, year, korekta, spouse, box: b.own[i]!, amount: own ?? "0.00" };
}

/** Is `me` (PESEL or NIP digits) the spouse (Podmiot2) on this return? Only when it matches Podmiot2 and not Podmiot1. */
function isSpouse(xml: string, me: string): boolean {
  if (!me) return false;
  const part = (n: string) => xml.match(new RegExp(`<(?:\\w+:)?${n}\\b[\\s\\S]*?</(?:\\w+:)?${n}>`))?.[0] ?? "";
  const ids = (p: string) => [digits(tag(p, "PESEL")), digits(tag(p, "NIP"))].filter(Boolean);
  return !ids(part("Podmiot1")).includes(me) && ids(part("Podmiot2")).includes(me);
}

/** The przychód from a return's XML (the e-Deklaracje form, P_<box> fields). `me`: your PESEL or NIP, never shown. */
export function fromXml(xml: string, me = ""): PitIncome {
  const form = xml.match(/kodSystemowy="([^"]+)"/)?.[1];
  const year = Number(tag(xml, "Rok"));
  if (!form || !/^PIT/.test(form) || !year) throw new Error("not a PIT return (no kodSystemowy or Rok)");
  return pick(form, year, tag(xml, "CelZlozenia") === "2", isSpouse(xml, digits(me)), (n) => tag(xml, `P_${n}`));
}

/**
 * The przychód from `pdftotext -layout` text of a return's PDF. The form prints the box number ("85.") over its
 * field, so the sum sits in the next lines, at about the same column, before the next box. undefined if not found.
 */
export function fromPdfText(text: string, spouse = false): PitIncome | undefined {
  const m = text.match(/PIT-(\d\d[A-Z]?)\s*\((\d+)\)/);
  const year = Number(text.match(/za rok podatkowy[\s\S]{0,200}?\b(20\d\d)\b/)?.[1] ?? text.match(/\b5\.\s*Rok\D{0,40}(20\d\d)/)?.[1]);
  if (!m || !year) return undefined;
  const form = `PIT-${m[1]} (${m[2]})`;
  const lines = text.split("\n");
  const box = (n: number) => {
    for (const [i, l] of lines.entries()) {
      const at = l.search(new RegExp(`(^|\\s)${n}\\.(\\s|$)`));
      if (at < 0 || !/RAZEM/.test(l)) continue;
      const next = l.slice(at).search(new RegExp(`\\s${n + 1}\\.(\\s|$)`));
      const end = next < 0 ? Infinity : at + next;
      for (const raw of [l.slice(0, end), ...lines.slice(i + 1, i + 3).map((x) => x.slice(0, end))]) {
        // e-US prints "30000 zł‚ 00 gr"; a filled form "30 000,00". The fix is after the sum, so its column holds.
        const row = raw.replace(/\s*zł\S?\s*(\d\d)\s*gr/g, ",$1");
        const hit = [...row.matchAll(/\d[\d  ]*,\d\d/g)].find((h) => h.index! >= at - 2);
        if (hit) return hit[0];
      }
    }
    return undefined;
  };
  try {
    // e-US prints only the ticked "Składasz:" choice: "1. zeznanie" or "2. korekta zeznania".
    const kind = text.match(/Składasz:[^\n]*\n(?:\s*\n)*\s*(\d\.\s*\S+)/)?.[1] ?? "";
    const r = pick(form, year, /korekt/i.test(kind) || /korekt[aę] zeznania\s*[x×✓☒]/i.test(text), spouse, box);
    return box(r.box) === undefined ? undefined : r;
  } catch {
    return undefined;
  }
}

/** The new tax.json text with pitIncome[year] = amount, other keys kept. */
export function withPitIncome(taxJson: string, year: number, amount: string): string {
  const a = plainAmount(amount);
  if (a === undefined) throw new Error(`"${amount}" is not a sum (like 123456.78; 0 if you filed no PIT for ${year})`);
  const cfg = taxJson.trim() ? JSON.parse(taxJson) : {};
  return JSON.stringify({ ...cfg, pitIncome: { ...(cfg.pitIncome ?? {}), [String(year)]: a } }, null, 2) + "\n";
}

/** The year whose return signs the yearly JPK you send next: it goes out in the year after the books' year. */
export function neededYear(today: string): number {
  const y = Number(today.slice(0, 4)), md = today.slice(5);
  return md <= "04-30" ? y - 2 : y - 1; // up to 30 April this year's sends; then next year's (for last year's books)
}
