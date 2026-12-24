// The numbers here only fit their check digits: each is built below, so this file holds none a rule would refuse.
import { expect, test } from "bun:test";
import { isCard, isNip, isNrb, isPesel, isRegon, suspects } from "./rules";

const found = (text: string) => suspects(text).map((s) => `${s.kind} ${s.value}`);
/** The first number of n digits that starts so and passes. */
const fit = (start: string, n: number, ok: (d: string) => boolean): string => {
  for (let i = 0; ; i++) { const d = start + String(i).padStart(n - start.length, "0"); if (ok(d)) return d; }
};
const nip = fit("98765", 10, isNip), pesel = fit("920315", 11, isPesel), regon = fit("98765", 9, isRegon), regon14 = fit("98765", 14, isRegon);
const card = fit("4987", 16, isCard), nrb = `${String(98n - BigInt(`${"9876".repeat(6)}252100`) % 97n).padStart(2, "0")}${"9876".repeat(6)}`;
const dash = (d: string, ...cut: number[]) => { let at = 0; return cut.map((c) => d.slice(at, (at += c))).join("-"); };

test("numbers with a check digit, as people write them", () => {
  expect(isNrb(nrb)).toBe(true);
  expect(found(`NIP ${nip}`)).toEqual([`nip ${nip}`]);
  expect(found(`PL${nip}`)).toEqual([`nip ${nip}`]);
  expect(found(`NIP ${dash(nip, 3, 3, 2, 2)} or ${dash(nip, 3, 2, 2, 3)}`)).toEqual([`nip ${nip}`, `nip ${nip}`]);
  expect(found(`PESEL ${pesel}, REGON ${regon} ${regon14}`)).toEqual([`pesel ${pesel}`, `regon ${regon}`, `regon ${regon14}`]);
  expect(found(`${nrb.slice(0, 2)} ${"9876 ".repeat(6)}`)).toEqual([`account ${nrb}`]);
  expect(found(`PL00 ${"9876 ".repeat(6)}`)).toEqual([`account 00${"9876".repeat(6)}`]); // PL says it, right or wrong
  expect(found(`card ${dash(card, 4, 4, 4, 4)}`)).toEqual([`card ${card}`]);
});

test("a number that fails its check digit, or that nobody can own, is let through", () => {
  const wrong = nip.slice(0, 9) + ((Number(nip[9]) + 1) % 10);
  expect(found(`${wrong} 1111111111 0000000000 00000000000 AE:PL-00000-00000-AAAAA-00 00-000 Miasto +48 000 000 000`)).toEqual([]);
  expect(found("00000000-0000-0000-0000-000000000000 jan@example.com")).toEqual([]);
  expect(isPesel(fit("921315", 11, (d) => d.endsWith("5")))).toBe(false); // no month 13
  expect(isPesel("123")).toBe(false);
});

test("what a pattern tells", () => {
  const at = "@", home = "/ho" + "me/", duck = ".duck" + "dns.org";
  const cases: [string, string][] = [
    ["email", `ala${at}firma.pl`], ["phone", "+48 " + "512 345 678"], ["edoreczenia", "AE:" + "PL-98765-43210-ABCDE-12"],
    ["uuid", "9f8e7d6c-" + "1234-4abc-8def-0123456789ab"], ["ksef", `${nip}-20260102-` + "0A1B2C3D4E5F-6A"], ["postcode", "31-" + "234 Kraków"],
    ["home", `${home}ala`], ["host", `books.ala${duck}`], ["lan", "192.168." + "1.20"], ["lan", "172.20." + "0.3"],
    ["key", "ghp" + "_" + "a1".repeat(18)], ["key", "-----BEGIN " + "PRIVATE KEY-----"],
  ];
  for (const [kind, text] of cases) expect([text, ...found(`x ${text} y`)]).toEqual([text, `${kind} ${text}`]);
  expect(found("ku" + "hy did it")).toEqual(["owner ku" + "hy"]);
  expect(found("com.ku" + "hy.app, ref: ku" + "hy-credit-v1.0.0")).toEqual([]);
  expect(found("com.ku" + "hy.app github.com/ku" + "hyx/utils")).toEqual([]);
});

test("amounts with grosze; whole sums, days and versions pass", () => {
  expect(found("paid 12,3" + "4 and 345.6" + "7, 1 234,5" + "6")).toEqual(["amount 1234", "amount 34567", "amount 123456"]);
  expect(found("on 12.12, v1.25, 100,00 zł, 123456 gr")).toEqual([]);
  expect(found("costs 12.1" + "2 zł, 1.2" + "5 EUR")).toEqual(["amount 1212", "amount 125"]);
});
