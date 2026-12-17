import { expect, test } from "bun:test";
import { actBody, splitAct, splitNote, unitCite } from "./split";

test("split: a long article without ustępy, and a long ustęp, go in parts of 3,000 letters", () => {
  const long = "Słowo ".repeat(700).trim();
  const us = splitAct(`Art. 1. Treść. ${long} Art. 2. 1. Pierwszy. ${long}. 2. Drugi krótki.`);
  expect(us.map((u) => unitCite(u, "PIT"))).toEqual(["art. 1 PIT (cz. 1)", "art. 1 PIT (cz. 2)", "art. 2 ust. 1 PIT (cz. 1)", "art. 2 ust. 1 PIT (cz. 2)", "art. 2 ust. 2 PIT"]);
  expect(us.every((u) => u.text.length <= 3000 + "Art. 2. ".length)).toBe(true);
  expect(us[3]!.text).toStartWith("Art. 2. ");
});

test("split: a rule in § parts; a note with no '## ' title; no annex keeps the whole text", () => {
  expect(splitAct("§ 1. Pierwszy. § 2. Drugi.").map((u) => unitCite(u, "RMF"))).toEqual(["§ 1 RMF", "§ 2 RMF"]);
  expect(splitNote("## Only\ntext")).toEqual([{ heading: "Only", text: ". Only. text" }]);
  expect(actBody("abc")).toBe("abc");
});
