import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { amountInWords, enWords } from "./words";

test("whole numbers in English words, British style", () => {
  const cases: [number, string][] = [[0, "zero"], [7, "seven"], [19, "nineteen"], [40, "forty"], [42, "forty-two"], [100, "one hundred"],
    [240, "two hundred and forty"], [5120, "five thousand one hundred and twenty"], [1_000_000, "one million"],
    [2_000_013, "two million thirteen"], [123_456_789_012, "one hundred and twenty-three billion four hundred and fifty-six million seven hundred and eighty-nine thousand twelve"]];
  for (const [n, w] of cases) expect(enWords(n)).toBe(w);
  for (const bad of [-1, 1.5, 1e12]) expect(() => enWords(bad)).toThrow(/no words/);
});

test("the sum as the provider prints it", () => {
  expect(amountInWords(gr(512_000), "PLN")).toBe("Five thousand one hundred and twenty PLN 0/100");
  expect(amountInWords(gr(150_05), "PLN")).toBe("One hundred and fifty PLN 5/100");
  expect(amountInWords(gr(-250), "PLN")).toBe("Minus two PLN 50/100");
});
