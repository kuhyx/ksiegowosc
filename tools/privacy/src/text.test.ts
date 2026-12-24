import { expect, test } from "bun:test";
import { amounts, isDummy, isNobodysMail, mails, numbers, plain, stamps, tokens, words } from "./text";

const values = (f: { value: string }[]) => f.map((x) => x.value);

test("plain: lower case, no Polish marks, one kind of space, as long as before", () => {
  expect(plain("ŁÓDŹ\u00a0Żółw")).toBe("lodz zolw");
  expect(plain("a😀b")).toHaveLength("a😀b".length);
});

test("numbers: 8 digits or more, however they are split; dates are none", () => {
  expect(values(numbers("NIP 111-111-11-11, konto 12 3456 7890, 1_234_567_8"))).toEqual(["1111111111", "1234567890", "12345678"]);
  expect(values(numbers("2026-12-31 20261231 31.12.2026 JPK_20261231 1234567"))).toEqual([]);
});

test("isDummy: nobody would think these are real", () => {
  expect(["00000000", "1111111111", "1234567890", "2000000000", "85010112345"].map(isDummy)).toEqual([true, true, true, true, false]);
});

test("amounts: as people and as code write them, in grosze; no dates, versions or parts of a number", () => {
  expect(values(amounts("1 234,56 zł; 1234.56; 1.234,56; 0,05"))).toEqual(["123456", "123456", "123456", "5"]);
  expect(values(amounts("gr(1_234_56), 1234_56, 123456, 1_234_567"))).toEqual(["123456", "123456", "123456", "1234567"]);
  expect(values(amounts("1_10_2026 2026-12-31 1.2.34 12.34% 1234"))).toEqual([]);
});

test("tokens, mails, moments and words", () => {
  expect(values(tokens("id AB12cd34EF56, JPK_V7M_2026-11, X509Certificate, 1234567890123"))).toEqual(["ab12cd34ef56"]);
  expect(values(mails("Jan@Example.com, bun-types@1.4.5"))).toEqual(["jan@example.com"]);
  expect(["jan@example.com", "a@b.example", "a@x.test", "a@example.com.pl"].map(isNobodysMail)).toEqual([true, true, true, false]);
  expect(values(stamps("2026-01-02 10:00:00 and 2026-01-02T10:00:00Z, 2026-01-02 10:00"))).toEqual(["2026-01-02T10:00:00", "2026-01-02T10:00:00"]);
  expect(values(words("Żabka, 2 szt."))).toEqual(["zabka", "2", "szt"]);
});
