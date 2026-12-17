import { expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { defaultIo, makeAsk, paths, today } from "./io";

test("one line reader: answers in order, trimmed; a withdrawn question gets none", async () => {
  const input = new PassThrough(), asked: string[] = [];
  const { ask, close } = makeAsk(input, (s) => asked.push(s));
  const a = ask("first? ");
  input.write("  yes \n");
  expect(await a).toBe("yes");
  const gone = ask("paste? ");
  gone.cancel();
  gone.cancel();
  const b = ask("second? ");
  input.write("2\n");
  expect(await b).toBe("2");
  expect(asked).toEqual(["first? ", "paste? ", "second? "]);
  close();
});

test("the real world by default; paths under the home; today in Warsaw", () => {
  const io = defaultIo();
  expect(io.fetch).toBe(fetch);
  expect(io.now).toBe(Date.now);
  expect(typeof io.ask).toBe("function");
  io.closeInput(); // no reader yet: nothing to close
  expect(paths("/h").eb.callback).toBe("/h/.local/share/ksiegowosc/bank/eb-callback.json");
  expect(today(Date.parse("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
});
