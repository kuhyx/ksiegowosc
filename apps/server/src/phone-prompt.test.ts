import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { OUT, parts, phonePromptDart } from "./phone-prompt";

test("the app's prompts are the ones made from SKILL.md now", () => {
  expect(readFileSync(OUT, "utf8")).toBe(phonePromptDart());
});

test("a skill that lost a section or breaks the Dart string is refused", () => {
  expect(() => parts("intro\n\n## Hard rules\nx")).toThrow("The firm");
  expect(() => phonePromptDart("i\n\n## Hard rules\n'''\n\n## The firm\ny")).toThrow("raw string");
});
