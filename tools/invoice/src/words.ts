// The sum in words, as the provider writes it on an English invoice: "Five thousand one hundred and twenty PLN 0/100".
import type { Grosze } from "@ksiegowosc/domain";

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", " thousand", " million", " billion"];

/** 0-999 in words, British style ("two hundred and forty"). */
function hundreds(n: number): string {
  const h = Math.trunc(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r]! : TENS[Math.trunc(r / 10)]! + (r % 10 ? `-${ONES[r % 10]}` : "");
  return [h ? `${ONES[h]} hundred` : "", rest].filter(Boolean).join(" and ");
}

/** A whole number in English words; zero is "zero". */
export function enWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e12) throw new Error(`no words for ${n}`);
  if (n === 0) return "zero";
  const parts: string[] = [];
  for (let i = 0; n > 0; i++, n = Math.trunc(n / 1000)) if (n % 1000) parts.unshift(hundreds(n % 1000) + SCALES[i]);
  return parts.join(" ");
}

/** 512000 grosze, "PLN" -> "Five thousand one hundred and twenty PLN 0/100". */
export function amountInWords(g: Grosze, currency: string): string {
  const w = enWords(Math.trunc(Math.abs(g) / 100));
  return `${g < 0 ? "Minus " : ""}${(g < 0 ? w : w[0]!.toUpperCase() + w.slice(1))} ${currency} ${Math.abs(g) % 100}/100`;
}
