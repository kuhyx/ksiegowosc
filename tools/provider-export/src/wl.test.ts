import { expect, test } from "bun:test";
import { WL_HOST, wlCheck, wlFirm, wlUrl } from "./wl";

const NIP = "1111111111", NRB = "61109010140000071219812874";

test("the URL goes to the MF host only, with clean digits", () => {
  const u = new URL(wlUrl("111-111-11-11", `PL${NRB.slice(0, 2)} ${NRB.slice(2)}`, "2026-12-08"));
  expect(u.host).toBe(WL_HOST);
  expect(u.pathname).toBe(`/api/check/nip/${NIP}/bank-account/${NRB}`);
  expect(u.searchParams.get("date")).toBe("2026-12-08");
  expect(() => wlUrl("123", NRB, "2026-12-08")).toThrow(/NIP/);
});

test("GET only; TAK means on the list, NIE not; other answers fail", async () => {
  const seen: string[] = [];
  const f = (answer: unknown, status = 200) => async (url: string, init?: { method?: string }) => {
    seen.push(`${init?.method} ${new URL(url).host}`);
    return { status, json: async () => answer };
  };
  expect((await wlCheck(NIP, NRB, "2026-12-08", f({ result: { accountAssigned: "TAK", requestId: "x" } }))).onList).toBe(true);
  expect((await wlCheck(NIP, NRB, "2026-12-08", f({ result: { accountAssigned: "NIE" } }))).onList).toBe(false);
  await expect(wlCheck(NIP, NRB, "2026-12-08", f({}))).rejects.toThrow(/accountAssigned/);
  await expect(wlCheck(NIP, NRB, "2026-12-08", f({}, 429))).rejects.toThrow(/429/);
  expect(new Set(seen)).toEqual(new Set([`GET ${WL_HOST}`]));
});

test("only costs over 15,000 zł gross need the check", async () => {
  const { wlCandidates } = await import("./wl");
  const xs = wlCandidates([{ number: "a", gross_price: 30_750 }, { number: "b", issue_date: "2026-12-01", gross_price: 1_500_001, seller_tax_code: NIP, seller_bank_account: null }]);
  expect(xs).toEqual([{ number: "b", date: "2026-12-01", nip: NIP, account: undefined, gross: 1_500_001 }]);
});

test("wlFirm: one GET to the MF host by NIP; no subject means not listed (normal while VAT-exempt)", async () => {
  const urls: string[] = [];
  const f = (body: unknown, status = 200) => async (u: string, i?: { method?: string }) => (urls.push(`${i?.method} ${u}`), { status, json: async () => body });
  expect(await wlFirm("111-111-11-11", "2026-12-10", f({ result: { subject: null, requestId: "r" } }))).toEqual({ listed: false, statusVat: null, requestId: "r" });
  expect(urls).toEqual([`GET https://${WL_HOST}/api/search/nip/${NIP}?date=2026-12-10`]);
  expect(await wlFirm(NIP, "2026-12-10", f({ result: { subject: { statusVat: "Czynny" } } }))).toEqual({ listed: true, statusVat: "Czynny", requestId: "" });
  expect(await wlFirm(NIP, "2026-12-10", f({ result: { subject: {} } }))).toEqual({ listed: true, statusVat: null, requestId: "" });
  expect(await wlFirm(NIP, "2026-12-10", f({}))).toMatchObject({ listed: false });
  expect(wlFirm(NIP, "2026-12-10", f({}, 400))).rejects.toThrow("HTTP 400");
  expect(wlFirm("12", "2026-12-10", f({}))).rejects.toThrow(/NIP/);
  expect(wlFirm(NIP, "10.12.2026" as any, f({}))).rejects.toThrow(/date/);
});
