// The PKO Bank Polski side link (side.ts): what differs from Revolut. The fake Enable Banking, a temp home, no network.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PKO, REVOLUT as RV, sideFetch } from "./side";
import { sideFinish, sideLinkCmd } from "./side-link";
import { ACC1, bankFetch } from "./fake-io";
import { B, C, SESSION, STORE, app, line, linked, session, setup } from "./fake-side";

const BANK = { name: "PKO Bank Polski", maximum_consent_validity: 180 * 86_400, psu_types: ["business", "personal"] };
const P = { session: `${C}enablebanking-pko-session.json`, conf: `${C}enablebanking-pko.json`, store: `${B}pko.json`, status: `${B}pko-status.json`, pending: `${B}eb-pko-pending.json`, callback: `${B}eb-pko-callback.json` };
const ACC = { uid: "p1", iban: ACC1, currency: "PLN" };
const setupPko = (b: object = {}) => setup({ aspsps: [BANK], aspsp: BANK.name, ...b });

test("a PKO nobody linked is silent: no status, no word, no call", async () => {
  const x = setupPko();
  app(x);
  expect(await sideFetch(x.io, PKO)).toBe(false);
  expect(existsSync(join(x.home, P.status))).toBe(false);
  expect([x.out, x.calls]).toEqual([[], []]);
  x.put(P.conf, { cpLinked: true }); // begun: now it says what is left
  await sideFetch(x.io, PKO);
  expect(x.get(P.status)).toMatchObject({ needed: true, reason: "new", command: "ksiegowosc bank pko" });
  x.done();
});

test("`bank pko`: PKO's own words, files and login; Revolut's and the main link stay as they are", async () => {
  const x = setupPko({ accounts: [{ uid: "p1", account_id: { iban: `PL${ACC1}` }, currency: "PLN" }], tx: [[line("a", "2026-12-01", -10)]] });
  linked(x);
  const before = x.get(SESSION);
  x.answers.push("");
  x.onSleep.push(() => void x.put(P.callback, { state: x.get(P.pending).state, code: "c1" }));
  await sideLinkCmd(x.io, PKO);
  const text = x.out.join("\n");
  expect(text).toContain("Poland, PKO Bank Polski, personal; log in and confirm in the IKO app; tick every account.");
  expect(text).toContain("PKO linked until 2027-06-01: PLN ••5387");
  expect(text).not.toContain("Revolut");
  expect(x.get(P.store).ops).toMatchObject([{ pocket: "PKO PLN ••5387", amount: -1000 }]);
  expect(x.get(P.store).ops[0].id).toMatch(/^pko-[0-9a-f]{16}$/);
  expect(x.get(SESSION)).toEqual(before);
  expect(existsSync(join(x.home, STORE))).toBe(false);
  x.done();
});

test("a new login gives the account a new uid: the week read again adds no line twice, at either bank", async () => {
  for (const [b, file, store] of [[PKO, P.session, P.store], [RV, SESSION, STORE]] as const) {
    const x = setupPko({ tx: [[line("a", "2026-12-01", -10)]] });
    app(x), x.put(file, session({ accounts: [ACC] }));
    await sideFetch(x.io, b, true);
    for (const uid of ["p2", "p3"]) {
      x.put(file, session({ accounts: [{ ...ACC, uid }] }));
      x.io.fetch = bankFetch({ tx: [[line("a", "2026-12-01", -10)]] }).f;
      await sideFetch(x.io, b, true);
    }
    expect(x.get(store).ops).toHaveLength(1);
    x.done();
  }
});

test("PKO lines with no entry_reference: a changed transaction_id is no new line, two alike on one day are two", async () => {
  const raw = (id: string) => ({ ...line("same", "2026-12-01", -4.4), entry_reference: null, transaction_id: id });
  const x = setupPko({ tx: [[raw("1"), raw("2")]] });
  app(x), x.put(P.session, session({ accounts: [ACC] }));
  await sideFetch(x.io, PKO, true);
  expect(x.get(P.store).ops).toHaveLength(2);
  x.io.fetch = bankFetch({ tx: [[raw("3"), raw("4")]] }).f;
  await sideFetch(x.io, PKO, true);
  expect(x.get(P.store).ops).toHaveLength(2);
  x.done();
});

test("a PKO login with no account says to link the accounts first", async () => {
  const x = setupPko({ accounts: [] });
  app(x);
  expect((await sideFinish(x.io, PKO, "c")).msg).toContain("pko: the login gave no account; link the accounts in");
  x.done();
});
