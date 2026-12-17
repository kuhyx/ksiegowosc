// Money is an integer number of grosze (1 zł = 100 gr). Never a float.
// The ONE rounding module: every tax calculation rounds through here.

export type Grosze = number & { readonly __brand: "grosze" };

export function gr(n: number): Grosze {
  if (!Number.isSafeInteger(n)) throw new RangeError(`not a whole number of grosze: ${n}`);
  return n as Grosze;
}

/** Parse "1234.56", "1234,56", "1 234,5" or "-0.07" into grosze, exactly (no float math). */
export function parsePln(text: string): Grosze {
  const s = text.replace(/[\s ]/g, "").replace(",", ".");
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new SyntaxError(`not a PLN amount: ${JSON.stringify(text)}`);
  const [, sign, zl, frac = ""] = m;
  const v = Number(zl) * 100 + Number(frac.padEnd(2, "0"));
  return gr(sign ? -v : v);
}

/** Format grosze as "1234.56" (the XML/JPK form). */
export function formatPln(g: Grosze): string {
  const neg = g < 0;
  const a = Math.abs(g);
  return `${neg ? "-" : ""}${Math.trunc(a / 100)}.${String(a % 100).padStart(2, "0")}`;
}

export const add = (...xs: Grosze[]): Grosze => gr(xs.reduce((s, x) => s + x, 0));
export const sub = (a: Grosze, b: Grosze): Grosze => gr(a - b);

/**
 * a * num / den, rounded half away from zero to whole grosze (the "pełne grosze" rule:
 * a half grosz or more rounds up). Uses BigInt, so no float error at any size.
 * Example: VAT 23% of 100.05 zł = mulDiv(10005, 23, 100) = 2301 gr (2301.15 → 2301).
 */
export function mulDiv(a: Grosze, num: number, den: number): Grosze {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den === 0) {
    throw new RangeError(`bad ratio ${num}/${den}`);
  }
  let p = BigInt(a) * BigInt(num);
  let d = BigInt(den);
  if (d < 0n) { p = -p; d = -d; }
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const q = (abs * 2n + d) / (2n * d); // half away from zero
  return gr(Number(neg ? -q : q));
}

/**
 * Round grosze to whole złoty, half away from zero ("zaokrąglenie do pełnych złotych":
 * below 50 gr down, 50 gr and more up). Used for tax bases and tax amounts in PIT/VAT returns.
 */
export function roundToZloty(g: Grosze): Grosze {
  return gr(mulDiv(g, 1, 100) * 100);
}

/**
 * A foreign amount (in its cents) times an exchange rate written as a decimal string ("4.3010"),
 * rounded to whole grosze. Exact: the rate becomes a ratio of integers, never a float.
 * Example: 100.00 EUR at 4.3010 = toPln(10000, "4.3010") = 43010 gr (430.10 zł).
 */
export function toPln(foreignCents: number, rate: string): Grosze {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(rate);
  if (!m) throw new SyntaxError(`not an exchange rate: ${JSON.stringify(rate)}`);
  const frac = m[2] ?? "";
  return mulDiv(gr(foreignCents), Number(m[1] + frac), 10 ** frac.length);
}
