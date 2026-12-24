import { expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { EbError, EnableBanking, acceptCallback, readOnly, linkGone, daysLeft, ebJwt, freshFromApi, toBankOp } from "./enable";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

test("the bearer token: RS256, kid = app id, Enable Banking's iss and aud, 1 hour", () => {
  const [h, b, sig] = ebJwt("app-1", pem, 1000).split(".");
  expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ typ: "JWT", alg: "RS256", kid: "app-1" });
  expect(JSON.parse(Buffer.from(b!, "base64url").toString())).toEqual({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: 1000, exp: 4600 });
  expect(createVerify("RSA-SHA256").update(`${h}.${b}`).verify(publicKey, Buffer.from(sig!, "base64url"))).toBe(true);
});

const zus = {
  entry_reference: "R1", status: "BOOK", credit_debit_indicator: "DBIT", transaction_amount: { amount: "800.00", currency: "PLN" },
  creditor: { name: "ZUS" }, creditor_account: { iban: "PL75600000020260000000000000" }, booking_date: "2026-12-15",
  transaction_date: "2026-12-14", remittance_information: ["Skladki ZUS", " 2026-11"], balance_after_transaction: { amount: "1000.00", currency: "PLN" },
};

test("a transaction as a BankOp: sign from DBIT/CRDT, the other side, title, balance; pending waits", () => {
  const o = toBankOp(zus)!;
  expect(o).toMatchObject({ date: "2026-12-14", booked: "2026-12-15", party: "ZUS", account: "75600000020260000000000000", amount: -80000, currency: "PLN", title: "Skladki ZUS 2026-11", balance: 100000 });
  expect(o.id).toStartWith("eb-");
  expect(toBankOp({ ...zus, credit_debit_indicator: "CRDT", debtor: { name: "Client" } })!).toMatchObject({ amount: 80000, party: "Client", account: "" });
  expect(toBankOp({ ...zus, status: "PDNG" })).toBeUndefined();
  expect(toBankOp(zus)!.id).toBe(o.id); // stable across fetches
});

test("null fields from the bank (some banks send them) count as absent", () => {
  const n = { ...zus, creditor: { name: null }, creditor_account: { iban: null }, remittance_information: null,
    balance_after_transaction: { amount: null }, transaction_date: null, bank_transaction_code: null, entry_reference: null };
  expect(toBankOp(n)!).toMatchObject({ date: "2026-12-15", party: "", account: "", title: "", balance: undefined, amount: -80000 });
  expect(toBankOp({ ...zus, creditor_account: null, debtor_account: null })!.account).toBe("");
});

test("the other side's account also from other.identification or the additional ids", () => {
  const nrb = "75600000020260000000000000";
  expect(toBankOp({ ...zus, creditor_account: { other: { identification: nrb, scheme_name: "BBAN" } } })!.account).toBe(nrb);
  expect(toBankOp({ ...zus, creditor_account: null, creditor_account_additional_identification: [{ identification: `PL${nrb}`, scheme_name: "BBAN" }] })!.account).toBe(nrb);
});

test("lines a CSV import already holds are skipped (same sum and balance within 3 days); new ones pass", () => {
  const api = toBankOp(zus)!;
  const csv = { ...api, id: "abc", date: "2026-12-13" };
  expect(freshFromApi([csv], [api])).toEqual([]);
  expect(freshFromApi([{ ...csv, balance: 5 as never }], [api])).toEqual([api]);
  expect(freshFromApi([api], [api])).toEqual([]);
});

test("the server passes a code on only for the link the CLI started, before it ends", () => {
  const p = { state: "s1", until: 2000 };
  expect(acceptCallback(p, { state: "s1", code: "c" }, 1000)).toEqual({ code: "c" });
  expect(acceptCallback(p, { state: "s1", error: "access_denied" }, 1000)).toEqual({ error: "access_denied" });
  expect(acceptCallback(p, { state: "other", code: "c" }, 1000)).toBeUndefined();
  expect(acceptCallback(p, { state: "s1", code: "c" }, 3000)).toBeUndefined();
  expect(acceptCallback(undefined, { state: "s1", code: "c" }, 1000)).toBeUndefined();
});

test("the client: mBank from the bank list, pages of transactions, a signed GET; days left", async () => {
  const calls: string[] = [], auth: any[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url}`);
    expect((init.headers as Record<string, string>).Authorization).toStartWith("Bearer ey");
    if (url.includes("/aspsps")) return Response.json({ aspsps: [{ name: "mBank Corporate" }, { name: "mBank", maximum_consent_validity: 15552000, psu_types: ["personal", "business"] }, { name: "ExampleBank" }] });
    if (url.includes("/auth")) return (auth.push(JSON.parse(String(init.body))), Response.json({ url: "https://bank/login" }));
    if (init.method === "DELETE") return (calls.push("deleted"), Response.json({}));
    if (url.includes("/accounts/gone")) return Response.json({ code: 401, message: "Session is expired", error: "EXPIRED_SESSION" }, { status: 401 });
    expect((init.headers as Record<string, string>)["Psu-Ip-Address"]).toBe("1.2.3.4");
    if (url.includes("continuation_key=k2")) return Response.json({ transactions: [zus] });
    return Response.json({ transactions: [zus], continuation_key: "k2" });
  }) as unknown as typeof fetch;
  const eb = new EnableBanking({ appId: "a", redirectUrl: "https://x/cb" }, pem, f, undefined, { "Psu-Ip-Address": "1.2.3.4" });
  expect(await eb.bank()).toEqual({ name: "mBank", maxSeconds: 15552000, psuTypes: ["personal", "business"] });
  expect((await eb.bank("examplebank")).name).toBe("ExampleBank");
  expect(eb.bank("Nope")).rejects.toThrow(/no "Nope"/);
  expect(await eb.start("mBank", new Date(0), "s", "personal", false)).toBe("https://bank/login");
  expect(auth[0].access.transactions_extended_history).toBe(false);
  const gone = await eb.transactions("gone", "2026-12-01").catch((e) => e);
  expect(gone).toBeInstanceOf(EbError);
  expect([gone.status, gone.code, linkGone(gone), linkGone(new Error("EXPIRED_SESSION"))]).toEqual([401, "EXPIRED_SESSION", true, false]);
  expect((await eb.transactions("u1", "2026-02-02")).length).toBe(2);
  expect(calls.at(-1)).toBe("GET https://api.enablebanking.com/accounts/u1/transactions?date_from=2026-02-02&continuation_key=k2");
  await eb.end("s1");
  expect(calls.slice(-2)).toEqual(["DELETE https://api.enablebanking.com/sessions/s1", "deleted"]);
  expect(daysLeft({ validUntil: "2026-12-31T00:00:00Z" } as never, Date.parse("2026-12-08T00:00:00Z"))).toBe(23);
});

test("the session from the bank's code: accounts with their IBAN digits; the session's status", async () => {
  const f = (async (url: string, init: RequestInit) => {
    if (init.method === "POST") return Response.json({ session_id: "s1", access: { valid_until: "2027-06-01T00:00:00Z" }, aspsp: { name: "mBank" }, psu_type: "business",
      accounts: [{ uid: "u1", account_id: { iban: "PL11 1140 2004 0000 3002 0135 5387" }, product: "mBiznes", currency: "PLN" }] });
    if (url.endsWith("/sessions/s2")) return Response.json({});
    return Response.json({ status: "AUTHORIZED" });
  }) as unknown as typeof fetch;
  const eb = new EnableBanking({ appId: "a", redirectUrl: "https://x/cb" }, pem, f);
  expect(await eb.session("c")).toEqual({ sessionId: "s1", validUntil: "2027-06-01T00:00:00Z", aspsp: "mBank", psuType: "business",
    accounts: [{ uid: "u1", iban: "11114020040000300201355387", name: "mBiznes", currency: "PLN" }] });
  expect(await eb.status("s1")).toBe("AUTHORIZED");
  expect(await eb.status("s2")).toBeUndefined();
});

test("read only: the client makes no payment call and asks the bank only for account information", async () => {
  for (const [m, p] of <[string, string][]>[["GET", "/aspsps?country=PL"], ["POST", "/auth"], ["POST", "/sessions"], ["GET", "/sessions/s1"], ["DELETE", "/sessions/s1"],
    ["GET", "/accounts/u1/transactions?date_from=2026-01-01"], ["GET", "/accounts/u1/balances"], ["GET", "/accounts/u1/details"]])
    expect([m, p, readOnly(m, p)]).toEqual([m, p, true]);
  for (const [m, p] of <[string, string][]>[["POST", "/payments"], ["GET", "/payments/x"], ["DELETE", "/payments/x"], ["POST", "/payments/bulk"], ["POST", "/accounts/u1/transactions"],
    ["DELETE", "/accounts/u1"], ["GET", "/sessions/s1/x"], ["PUT", "/sessions/s1"], ["POST", "/auth/x"], ["GET", "/accounts/u1/../../payments"]])
    expect([m, p, readOnly(m, p)]).toEqual([m, p, false]);
  const sent: string[] = [];
  const eb = new EnableBanking({ appId: "a", redirectUrl: "https://x/cb" }, pem, (async (url: string) => (sent.push(url), Response.json({}))) as unknown as typeof fetch);
  expect((eb as any).call("POST", "/payments", {})).rejects.toThrow(/refused: POST \/payments is not a read-only call/);
  expect(sent).toEqual([]);
  let body: any;
  const eb2 = new EnableBanking({ appId: "a", redirectUrl: "https://x/cb" }, pem, (async (_u: string, i: RequestInit) => (body = JSON.parse(String(i.body)), Response.json({ url: "u" }))) as unknown as typeof fetch);
  await eb2.start("mBank", new Date(0), "s", "business");
  expect(Object.keys(body.access).sort()).toEqual(["transactions_extended_history", "valid_until"]);
  expect(JSON.stringify(body)).not.toMatch(/payment/i);
});
