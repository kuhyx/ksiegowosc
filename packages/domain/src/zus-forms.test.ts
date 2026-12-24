import { expect, test } from "bun:test";
import { schemeForms, TITLE_CODE } from "./zus-forms";

const value = (f: { fields: { field: string; value: string }[] }, name: string) => f.fields.find((x) => x.field.startsWith(name))?.value;

test("2026-09: ZWUA ends 05 40 0 0 with cause 600, ZUA starts 05 70 0 0, same day, by 2026-09-08", () => {
  const r = schemeForms("2026-09", "ulgaNaStart", "preferential", { sickness: false });
  expect(r.by).toBe("2026-09-08");
  const [zwua, zua] = r.forms;
  expect(zwua!.form).toBe("ZWUA");
  expect(value(zwua!, "01 kod tytułu")).toBe("05 40 0 0");
  expect(value(zwua!, "02 data")).toBe("2026-09-01");
  expect(value(zwua!, "03 kod przyczyny")).toMatch(/^600/);
  expect(zua!.form).toBe("ZUA");
  expect(value(zua!, "01 kod tytułu")).toBe("05 70 0 0");
  expect(value(zua!, "01 data powstania")).toBe("2026-09-01");
  expect(value(zua!, "02 emerytalne")).toBe("X");
  expect(value(zua!, "05 wypadkowe")).toBe("X");
  expect(value(zua!, "04 chorobowe")).toMatch(/^empty/);
  expect(value(zua!, "02 oddział NFZ")).toBe("01R");
  expect(zua!.fields.some((f) => f.block === "VIII" && f.value === "X")).toBe(false);
});

test("with sickness cover the ZUA asks for it in block VIII from the same day", () => {
  const zua = schemeForms("2026-09", "ulgaNaStart", "preferential", { sickness: true }).forms[1]!;
  expect(value(zua, "05 chorobowe")).toBe("X");
  expect(value(zua, "06 data")).toBe("2026-09-01");
});

test("2028-09: preferential ends, full ZUS starts with 05 10 0 0", () => {
  const [zwua, zua] = schemeForms("2028-09", "preferential", "full", { sickness: false }).forms;
  expect(value(zwua!, "01 kod tytułu")).toBe(TITLE_CODE.preferential);
  expect(value(zua!, "01 kod tytułu")).toBe("05 10 0 0");
});
