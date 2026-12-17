import { expect, test } from "bun:test";
import { getRuling, htmlText, rulingRows, searchRulings } from "./eureka";

const json = (status: number, body: unknown) => async () => ({ status, json: async () => body });

test("EUREKA: HTTP errors named; empty answers give nothing; the TRESC field is the fallback", async () => {
  await expect(searchRulings("x", 3, json(500, {}))).rejects.toThrow("EUREKA: HTTP 500");
  await expect(getRuling("1", json(404, {}))).rejects.toThrow("EUREKA: HTTP 404");
  expect(await searchRulings("x", 3, json(200, {}))).toEqual([]);
  expect(await searchRulings("x", 3, json(200, { results: [{}] }))).toEqual([{ id: "", sig: "", date: "", title: "", kind: "" }]);
  expect(await getRuling("1", json(200, { dokument: { fields: [{ key: "TRESC", value: "<p>A&#65;</p>" }] } }))).toBe("AA");
  expect(await getRuling("1", json(200, {}))).toBe("");
});

test("rulingRows: a long ruling goes in parts of about 3,000 letters, cited 'cz. n'", () => {
  const h = { id: "7", sig: "SIG", date: "2026-01-02", title: "Teza", kind: "Interpretacja" };
  const rows = rulingRows(h, "słowo ".repeat(1200).trim());
  expect(rows.map((r) => r.cite)).toEqual(["SIG (cz. 1)", "SIG (cz. 2)", "SIG (cz. 3)"]);
  expect(rows.every((r) => r.text.startsWith("Teza\n") && r.text.length <= 3006)).toBe(true);
  expect(htmlText("<script>x</script>a<style>y</style>&quot;&lt;&gt;")).toBe("a \"<>");
});
