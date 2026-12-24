import { expect, test } from "bun:test";
import { clearClipboard, clipboard, hiddenLine, openUrl } from "./desk";

const NONE = ["/no/such/program"];

test("openUrl starts the opener and does not wait; a missing one says so", () => {
  expect(openUrl("https://example.invalid/", ["true"])).toBe(true);
  expect(openUrl("https://example.invalid/", NONE)).toBe(false);
});

test("clipboard: what the reader prints; null when it fails or is missing; emptying it never throws", () => {
  expect(clipboard(["printf", "abc"])).toBe("abc");
  expect(clipboard(["false"])).toBeNull();
  expect(clipboard(NONE)).toBeNull();
  clearClipboard(["true"]);
  clearClipboard(NONE);
});

test("hiddenLine: the line typed, trimmed; stopped: empty, and stopping twice is fine", async () => {
  expect(await hiddenLine("p", ["printf", " tok \n"], ["true"]).done).toBe("tok");
  const waiting = hiddenLine("p", ["sleep", "5"], ["true"]);
  waiting.stop();
  waiting.stop();
  expect(await waiting.done).toBe("");
  const real = hiddenLine("p");
  real.stop();
  expect(await real.done).toBe("");
});
