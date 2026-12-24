// `bank link` against a fake Enable Banking in a temp home: no network, no real key, no real home.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { linkCmd, redirectUrl } from "./link-cli";
import { ACC1, ACC2, ACC3, APP, PEM, bankFetch, fakeIo, tx } from "./fake-io";

// The PC's own services set it, and the night run starts from them: the tests want the example host.
delete process.env.KSIEGOWOSC_PUBLIC_HOST;

const PENDING = ".local/share/ksiegowosc/bank/eb-pending.json", CALLBACK = ".local/share/ksiegowosc/bank/eb-callback.json";
const CONF = ".config/ksiegowosc/enablebanking.json", STORE = ".local/share/ksiegowosc/bank/ops.json";
const setup = (b: Parameters<typeof bankFetch>[0] = {}) => {
  const bank = bankFetch(b), x = fakeIo({ fetch: bank.f });
  x.put(".config/ksiegowosc/tax.json", { firmStart: "2026-02-02" });
  return { ...x, calls: bank.calls };
};
const linked = (x: ReturnType<typeof setup>, cfg: object = {}) => {
  x.put(CONF, { appId: APP, redirectUrl: "https://x/cb", ...cfg });
  x.put(".config/ksiegowosc/enablebanking.pem", PEM);
};
/** The address you land on after the bank, as you would paste it. */
const landed = (x: ReturnType<typeof setup>, extra = "code=c1") => () => ` https://x/cb?state=${x.get(PENDING).state}&${extra}`;

test("first link: the newest key from Downloads, waits while the app is not active, pasted address, one account, then fetch", async () => {
  const x = setup({ notActive: 1, tx: [[tx("a", "2026-12-01", 100)]] });
  const older = x.put(`Downloads/${APP.replace("abcd", "0000")}.pem`, "old");
  utimesSync(older, new Date(0), new Date(0));
  x.put(`Downloads/${APP}.pem`, PEM);
  x.put("Downloads/other.pem", "x");
  x.answers.push(landed(x));
  await linkCmd(x.io);
  expect(x.get(CONF)).toEqual({ appId: APP, redirectUrl: "https://books.example.com/bank/callback", aspsp: "mBank", psuType: "personal", iban: ACC1 });
  expect(existsSync(join(x.home, `Downloads/${APP}.pem`))).toBe(false);
  expect(existsSync(join(x.home, PENDING))).toBe(false);
  expect(x.get(STORE).ops).toHaveLength(1);
  const text = x.out.join("\n");
  expect(text).toContain("not active yet");
  expect(text).toContain("Access for 180 days, read-only, with the long history");
  expect(text).toMatch(/linked \*+5387 until 2027-06-01/);
  expect(text).not.toContain(ACC1);
  expect(x.spawned).toContainEqual(["xdg-open", "https://bank.example/login"]);
  expect(x.spawned).toContainEqual(["cancel"]);
  expect(x.calls.filter((c) => c.includes("/aspsps"))).toHaveLength(2);
  x.done();
});

test("no key yet: the control panel opens and the .pem is awaited; none in 20 minutes is an error", async () => {
  const x = setup();
  await expect(linkCmd(x.io)).rejects.toThrow(/no .pem came/);
  expect(x.spawned[0]).toEqual(["xdg-open", "https://enablebanking.com/cp/applications"]);
  x.done();
  const y = setup();
  y.onSleep.push(() => void y.put(`Downloads/${APP}.pem`, PEM));
  y.answers.push(landed(y, "error=access_denied"));
  await expect(linkCmd(y.io)).rejects.toThrow("the bank said no: access_denied");
  expect(existsSync(join(y.home, PENDING))).toBe(false);
  expect(y.get(CONF).appId).toBe(APP);
  y.done();
});

test("another bank: linked in the control panel once, the user type asked, a callback from another try ignored, the account picked", async () => {
  const x = setup({ accounts: [{ uid: "u1", account_id: { iban: `PL${ACC1}` } }, { uid: "u2", account_id: { iban: ACC2 }, name: "Biz", currency: "PLN" }], tx: [[]] });
  linked(x, { aspsp: "mBank", psuType: "personal", iban: ACC1 });
  x.put(STORE, { account: ACC3, ops: [{ id: "eb-1", date: "2026-11-01" }] });
  x.answers.push("", "b", "", "2");
  x.onSleep.push(() => void x.put(CALLBACK, { state: "other" }), () => void x.put(CALLBACK, { state: x.get(PENDING).state, code: "c" }));
  await linkCmd(x.io, ["ExampleBank"]);
  expect(x.get(CONF)).toMatchObject({ aspsp: "ExampleBank", psuType: "business", iban: ACC2, cpLinked: ["mBank", "ExampleBank"] });
  const text = x.out.join("\n");
  expect(text).toContain("ExampleBank opens now (business login)");
  // Both pages (control panel and login) say that some banks want a code.
  expect(text.split("their page asks for a code").length).toBe(3);
  expect(text).toContain("that address is from another try");
  expect(text).toMatch(/ {2}2\. \*+0000 Biz PLN/);
  expect(text).toMatch(/the lines of \*+1111 moved to .*ops-1111-2026-12-09\.json/);
  expect(readdirSync(join(x.home, ".local/share/ksiegowosc/bank"))).toContain("ops-1111-2026-12-09.json");
  x.done();
});

test("mBank again: no long history once its lines are in; the user type from the question; unknown pick takes the first", async () => {
  const x = setup({ aspsps: [{ name: "mBank", psu_types: ["personal", "business"] }], validUntil: "2026-12-20T00:00:00Z",
    accounts: [{ uid: "u1", account_id: { iban: ACC2 } }, { uid: "u2", account_id: { iban: ACC3 } }], tx: [[]] });
  linked(x, { iban: ACC1 });
  x.put(STORE, { account: ACC1, ops: [{ id: "eb-1", date: "2026-11-01" }] });
  x.answers.push("p", landed(x), "9");
  await linkCmd(x.io, []);
  const text = x.out.join("\n");
  expect(text).toContain("p = personal (online.mbank.pl), b = business (CompanyNet)");
  expect(text).toContain("Access for 90 days, read-only.\n");
  expect(x.get(CONF)).toMatchObject({ psuType: "personal", iban: ACC2 });
  x.done();
});

test("a user type from the command line; the bank gives no account; no answer in 15 minutes; errors that are not 'not active'", async () => {
  const x = setup({ accounts: [] });
  linked(x);
  x.answers.push(landed(x));
  await expect(linkCmd(x.io, ["mBank", "business"])).rejects.toThrow("bank link mBank personal");
  x.answers.push(landed(x));
  await expect(linkCmd(x.io, ["personal"])).rejects.toThrow("bank link mBank business");
  await expect(linkCmd(x.io)).rejects.toThrow(/no answer from the bank in 15 min/);
  expect(existsSync(join(x.home, PENDING))).toBe(false);
  x.done();
  const y = setup({ notActive: 1e6 });
  linked(y);
  await expect(linkCmd(y.io)).rejects.toThrow(/not active/);
  y.done();
  const z = setup({ aspsps: [] });
  linked(z);
  await expect(linkCmd(z.io)).rejects.toThrow(/no "mBank"/);
  z.done();
});

test("the redirect address: KSIEGOWOSC_PUBLIC_HOST, else an example host", () => {
  const was = process.env.KSIEGOWOSC_PUBLIC_HOST;
  delete process.env.KSIEGOWOSC_PUBLIC_HOST;
  expect(redirectUrl()).toBe("https://books.example.com/bank/callback");
  process.env.KSIEGOWOSC_PUBLIC_HOST = "host.example.com";
  expect(redirectUrl()).toBe("https://host.example.com/bank/callback");
  if (was === undefined) delete process.env.KSIEGOWOSC_PUBLIC_HOST;
  else process.env.KSIEGOWOSC_PUBLIC_HOST = was;
});
