// The bank link renewed from the phone (docs/bank.md): the consent ends after at most 180 days, and the login then
// needs you anyway (mBank: a yes in its app; UniCredit: the OTP code from the provider app). So the app starts it and
// the server's /bank/callback finishes it; the PC is not needed. Only an account linked once on the PC
// (`ksiegowosc bank link`: the key, the control panel, the user type and the account are known) can be renewed here.
// Read-only like the rest: the same Enable Banking client with its list of allowed calls.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import type { BankOp } from "./mbank";
import { type EbConfig, type EbSession, EnableBanking, daysLeft } from "./enable";
import { fetchCmd } from "./eb-fetch";
import { type Io, note, paths, readJ, save } from "./io";

/** What the app shows: the bank, the link's end, the note that needs you, and if the phone can renew the link. */
export interface RelinkState {
  bank: string | null;
  linked: boolean;
  until: string | null;
  daysLeft: number | null;
  note: string | null;
  /** The phone can renew it (else: `ksiegowosc bank link` on the PC, once). */
  ready: boolean;
}

/** A link started from the phone: its callback is finished by the server, not by the CLI. */
export interface PhonePending { state: string; until: number; by: "phone" }

const conf = (io: Io): EbConfig | undefined => (existsSync(paths(io.home).eb.conf) ? readJ(paths(io.home).eb.conf) : undefined);

export function relinkState(io: Io): RelinkState {
  const EB = paths(io.home).eb, cfg = conf(io);
  const s: EbSession | undefined = existsSync(EB.session) ? readJ(EB.session) : undefined;
  const left = s ? daysLeft(s, io.now()) : null;
  const name = cfg?.aspsp ?? "mBank";
  const ready = !!cfg && existsSync(EB.pem) && !!cfg.psuType && !!cfg.iban && (cfg.cpLinked ?? ["mBank"]).includes(name);
  // A bank never linked that the phone cannot link either (UniCredit turned it down): no line about it on Start.
  const bank = cfg && (s || ready) ? name : null;
  return {
    bank, linked: !!s && !s.ended && left! >= 0, until: s ? (s.ended ?? s.validUntil).slice(0, 10) : null, daysLeft: left,
    note: existsSync(EB.note) ? readFileSync(EB.note, "utf8").trim() || null : null, ready,
  };
}

/** Starts the bank's login for the phone; the address to open in the phone's browser. */
export async function relinkStart(io: Io): Promise<{ bank: string; url: string }> {
  const P = paths(io.home), EB = P.eb, cfg = conf(io);
  if (!relinkState(io).ready) throw new Error("link this bank once on the PC first: ksiegowosc bank link");
  const eb = new EnableBanking(cfg!, readFileSync(EB.pem, "utf8"), io.fetch, io.now);
  const m = await eb.bank(cfg!.aspsp ?? "mBank");
  const days = Math.min(180, Math.floor(m.maxSeconds / 86_400)), state = randomBytes(16).toString("hex");
  // The long history only when the store has no line from the API yet (as `bank link` does).
  const store = existsSync(P.store) ? readJ(P.store) : { ops: [] };
  const longHistory = !(store.account === cfg!.iban && store.ops.some((o: BankOp) => o.id.startsWith("eb-")));
  const url = await eb.start(m.name, new Date(io.now() + days * 86_400_000), state, cfg!.psuType!, longHistory);
  save(EB.pending, { state, until: io.now() + 15 * 60_000, by: "phone" } satisfies PhonePending);
  return { bank: m.name, url };
}

/** The bank's code from /bank/callback: the new session for the same account, then the new lines. */
export async function relinkFinish(io: Io, code: string): Promise<{ ok: boolean; msg: string }> {
  const EB = paths(io.home).eb, cfg = conf(io), bank = cfg?.aspsp ?? "mBank";
  if (!cfg) return { ok: false, msg: "bank: no link is set up; run: ksiegowosc bank link" };
  try {
    const eb = new EnableBanking(cfg, readFileSync(EB.pem, "utf8"), io.fetch, io.now);
    const s = await eb.session(code);
    if (!s.accounts.some((a) => a.iban === cfg.iban)) {
      const msg = `bank: the ${bank} login gave another account; run: ksiegowosc bank link`;
      return note(io, msg), { ok: false, msg };
    }
    save(EB.session, s), rmSync(EB.note, { force: true });
    await fetchCmd(io, true).catch((e) => io.log(`bank: linked, but the first read failed: ${(e as Error).message}`));
    return { ok: true, msg: `${bank} linked until ${s.validUntil.slice(0, 10)}` };
  } catch (e) {
    const msg = `bank: the ${bank} link failed (${(e as Error).message.slice(0, 120)}); run: ksiegowosc bank link`;
    return note(io, msg), { ok: false, msg };
  }
}
