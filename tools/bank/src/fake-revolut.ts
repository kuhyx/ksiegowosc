// For the Revolut tests: the paths in a temp home, a linked home, and a booked line with a currency of its own.
import { ACC1, ACC2, APP, PEM, T0, bankFetch, fakeIo, tx } from "./fake-io";

export const C = ".config/ksiegowosc/", B = ".local/share/ksiegowosc/bank/";
export const CONF = `${C}enablebanking.json`, SESSION = `${C}enablebanking-revolut-session.json`, RCONF = `${C}enablebanking-revolut.json`;
export const STORE = `${B}revolut.json`, STATUS = `${B}revolut-status.json`, PENDING = `${B}eb-revolut-pending.json`, CALLBACK = `${B}eb-revolut-callback.json`;
export const NOTE = ".local/share/ksiegowosc/revolut/note.txt", MBANK_NOTE = `${B}note.txt`;
export const day = 86_400_000, iso = (ms: number) => new Date(ms).toISOString();
export const REVOLUT = { name: "Revolut", maximum_consent_validity: 180 * 86_400, psu_types: ["personal", "business"] };
export const PLN = { uid: "u1", iban: `PL${ACC1}`, currency: "PLN" }, EUR = { uid: "u2", iban: ACC2, currency: "EUR" };
export const session = (over: object = {}) => ({ sessionId: "s", validUntil: iso(T0 + 100 * day), aspsp: "Revolut", psuType: "personal", accounts: [PLN, EUR], ...over });

export const setup = (b: Parameters<typeof bankFetch>[0] = {}, over = {}) => {
  const bank = bankFetch({ aspsps: [REVOLUT], aspsp: "Revolut", ...b }), x = fakeIo({ fetch: bank.f, ...over });
  return { ...x, calls: bank.calls };
};
export type X = ReturnType<typeof setup>;
export const app = (x: X) => (x.put(CONF, { appId: APP, redirectUrl: "https://x.example/bank/callback", aspsp: "mBank" }), x.put(`${C}enablebanking.pem`, PEM));
export const linked = (x: X, s: object = {}) => (app(x), x.put(SESSION, session(s)));
/** A booked line of a pocket with its own currency. */
export const line = (ref: string, date: string, amount: number, currency?: string) => {
  const t = tx(ref, date, amount);
  return currency ? { ...t, transaction_amount: { ...t.transaction_amount, currency } } : { ...t, transaction_amount: { amount: t.transaction_amount.amount } };
};

