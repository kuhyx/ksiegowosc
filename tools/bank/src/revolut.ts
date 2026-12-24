// Revolut (all currency pockets) over PSD2 through Enable Banking: a second, separate link next to the bank's
// (docs/bank.md). Same app and key (enablebanking.json, .pem); its own session (enablebanking-revolut-session.json),
// its own store (bank/revolut.json, the BankOp shape, the currency kept, each line labelled with its pocket) and its own
// note. Nothing here touches the mBank link. Read-only like the rest: the same client with its list of allowed calls.
//   bank revolut        the one login (revolutLinkCmd), or the phone's link /bank/revolut/start?k=TOKEN (apps/server)
//   bank fetch          also runs revolutFetch: the daily timer needs no change
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { mask } from "./match";
import type { BankOp } from "./mbank";
import { type EbAccount, type EbConfig, type EbError, type EbSession, EnableBanking, daysLeft, linkGone, toBankOp } from "./enable";
import { psuHeaders } from "./eb-fetch";
import { type Io, open, paths, readJ, save } from "./io";

export const BANK = "Revolut";
export const COMMAND = "ksiegowosc bank revolut";
/** The control panel: where each account is linked once (restricted mode: "you can only fetch data from accounts linked to the application"). */
export const CP = "https://enablebanking.com/cp/applications";
const DAY = 86_400_000;

/** What you chose once: the user type, and that the accounts are linked in the control panel. */
export interface RvConf { psuType?: "personal" | "business"; cpLinked?: boolean }
/** A Revolut line: a BankOp, plus the pocket it belongs to ("Revolut EUR ••1234"). */
export type RvOp = BankOp & { pocket: string };
export interface RvStore { accounts: { uid: string; iban: string; currency: string; pocket: string }[]; ops: RvOp[] }
/** What another app's server turns into a notice (bank/revolut-status.json); written by every fetch and link. */
export interface RvStatus {
  /** Needs you: never linked, ending within 14 days, ended, or the last read failed. */
  needed: boolean;
  reason: "new" | "expiring" | "ended" | "failed" | "ok";
  /** One click: the server starts the login at Revolut and finishes the link when the bank sends the browser back. */
  link: string | null;
  command: string;
  /** The control panel, and whether the accounts are linked there already (done by `bank revolut`). */
  cpUrl: string;
  cpDone: boolean;
  until: string | null;
  daysLeft: number | null;
  updated: string;
}

const conf = (io: Io): RvConf => (existsSync(paths(io.home).revolut.conf) ? readJ(paths(io.home).revolut.conf) : {});
const mainConf = (io: Io): EbConfig | undefined => (existsSync(paths(io.home).eb.conf) ? readJ(paths(io.home).eb.conf) : undefined);
const session = (io: Io): EbSession | undefined => (existsSync(paths(io.home).revolut.session) ? readJ(paths(io.home).revolut.session) : undefined);
const client = (io: Io, cfg: EbConfig, psu?: Record<string, string>) =>
  new EnableBanking(cfg, readFileSync(paths(io.home).eb.pem, "utf8"), io.fetch, io.now, psu);

/** "Revolut EUR ••1234": the label of a pocket (the last four of its IBAN when it has one). */
export const pocketOf = (a: Pick<EbAccount, "iban" | "currency">) => `${BANK} ${a.currency ?? "?"}${a.iban ? ` ••${a.iban.slice(-4)}` : ""}`;

/** The secret in the link; made on first use, kept in ~/.config/ksiegowosc (mode 600). */
export function linkToken(io: Io): string {
  const f = paths(io.home).revolut.token;
  if (existsSync(f)) return readFileSync(f, "utf8").trim();
  const t = randomBytes(24).toString("hex");
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  writeFileSync(f, `${t}\n`, { mode: 0o600 });
  return t;
}

/** The one link for your phone or PC; the server (bank-callback.ts) takes the token and starts the login. */
export function startLink(io: Io): string | null {
  const cfg = mainConf(io);
  if (!cfg || !existsSync(paths(io.home).eb.pem)) return null;
  return `${new URL(cfg.redirectUrl).origin}/bank/revolut/start?k=${linkToken(io)}`;
}

/** Writes what the app shows; `failed` marks a read that went wrong. Nothing when there is no app and key yet. */
export function writeStatus(io: Io, failed = false): RvStatus | undefined {
  const link = startLink(io);
  if (!link) return undefined;
  const s = session(io), left = s ? daysLeft(s, io.now()) : null;
  const ended = !!s && (!!s.ended || left! < 0);
  const reason: RvStatus["reason"] = !s ? "new" : ended ? "ended" : left! <= 14 ? "expiring" : failed ? "failed" : "ok";
  const st: RvStatus = {
    needed: reason !== "ok", reason, link, command: COMMAND, cpUrl: CP, cpDone: !!conf(io).cpLinked,
    until: s ? (s.ended ?? s.validUntil).slice(0, 10) : null, daysLeft: left, updated: new Date(io.now()).toISOString(),
  };
  save(paths(io.home).revolut.status, st);
  return st;
}

/** The note for the morning remind; none (and the file gone) when all is well. */
function rnote(io: Io, line?: string): void {
  const f = paths(io.home).revolut.note;
  if (!line) return rmSync(f, { force: true });
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  writeFileSync(f, `${line}\n`, { mode: 0o600 });
  io.log(line);
}

/** New booked lines of every pocket into revolut.json. false when there is no link, it ended, or the bank holds reads back. */
export async function revolutFetch(io: Io, quiet = false, psu?: Record<string, string>): Promise<boolean> {
  const R = paths(io.home).revolut, cfg = mainConf(io), s = session(io);
  if (!cfg || !existsSync(paths(io.home).eb.pem) || !s) {
    writeStatus(io);
    if (!quiet) io.log(`no Revolut link yet: run \`${COMMAND}\` once`);
    return false;
  }
  const left = daysLeft(s, io.now());
  const ended = (why: string) => (rnote(io, `revolut: ${why}; run: ${COMMAND} (a 2 minute login in the Revolut app)`), writeStatus(io), false);
  if (s.ended || left < 0) return ended(`the link to Revolut ended on ${(s.ended ?? s.validUntil).slice(0, 10)}`);
  const store: RvStore = existsSync(R.store) ? readJ(R.store) : { accounts: [], ops: [] };
  const eb = client(io, cfg, psu ?? (quiet || !io.stdinTTY ? {} : await psuHeaders(io)));
  const kept: RvOp[] = [...store.ops], failed: string[] = [];
  let seen = 0, fresh = 0;
  for (const acc of s.accounts) {
    const pocket = pocketOf(acc), ids = new Set(kept.map((o) => o.id));
    const last = kept.filter((o) => o.pocket === pocket).map((o) => o.date).sort().at(-1);
    // The first read goes back two years (the bank may refuse: then 89 days); the next ones a week before the last line.
    const from = new Date(last ? Date.parse(last) - 7 * DAY : io.now() - 730 * DAY).toISOString().slice(0, 10);
    try {
      const raw = await eb.transactions(acc.uid, from).catch((e) => {
        if (last || linkGone(e) || (e as EbError).status === 429) throw e;
        io.log(`the bank refused history from ${from} for ${pocket}; taking the last 89 days`);
        return eb.transactions(acc.uid, new Date(io.now() - 89 * DAY).toISOString().slice(0, 10));
      });
      for (const t of raw) {
        const op = toBankOp({ ...t, transaction_amount: { ...t.transaction_amount, currency: t.transaction_amount?.currency ?? acc.currency } });
        if (!op) continue;
        seen++;
        const id = `rv-${createHash("sha256").update(`${acc.uid}|${op.id}`).digest("hex").slice(0, 16)}`;
        if (!ids.has(id)) (ids.add(id), kept.push({ ...op, id, pocket }), fresh++);
      }
    } catch (e) {
      if (linkGone(e)) return save(R.session, { ...s, ended: new Date(io.now()).toISOString() }), ended(`Revolut ended the link early (${(e as EbError).code})`);
      if ((e as EbError).status === 429) return io.log("Revolut allows only a few reads a day without you (PSD2); it tries again tomorrow"), false;
      failed.push(`${pocket}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  const all = kept.sort((a, b) => a.date.localeCompare(b.date));
  save(R.store, { accounts: s.accounts.map((a) => ({ uid: a.uid, iban: a.iban, currency: a.currency ?? "", pocket: pocketOf(a) })), ops: all } satisfies RvStore);
  io.log(`Revolut ${s.accounts.map((a) => pocketOf(a).slice(BANK.length + 1)).join(", ")}: ${seen} booked lines, ${fresh} new; ${all.length} in ${R.store}`);
  if (failed.length) rnote(io, `revolut: could not read ${failed.join("; ")}. If a pocket is new, link it in ${CP} (Linked accounts), then run: ${COMMAND}`);
  else if (left <= 14) rnote(io, `revolut: the link ends in ${left} days; run: ${COMMAND}`);
  else rnote(io);
  writeStatus(io, failed.length > 0);
  return !failed.length;
}

/** Starts the login at Revolut; the address to open. `by` "revolut": the server finishes it; "cli": the waiting command does. */
export async function revolutStart(io: Io, by: "revolut" | "cli", psuArg?: "personal" | "business"): Promise<string> {
  const cfg = mainConf(io);
  if (!cfg || !existsSync(paths(io.home).eb.pem)) throw new Error("no Enable Banking app and key yet: run `ksiegowosc bank link` once (mBank), the same app serves Revolut");
  const eb = client(io, cfg), m = await eb.bank(BANK), psu = psuArg ?? conf(io).psuType ?? "personal";
  if (!m.psuTypes.includes(psu)) throw new Error(`Revolut has no ${psu} login in Enable Banking (it has: ${m.psuTypes.join(", ")})`);
  const days = Math.min(180, Math.floor(m.maxSeconds / 86_400)), state = randomBytes(16).toString("hex");
  // The long history only on the first link (a bank can end a session when such a read is repeated).
  const url = await eb.start(m.name, new Date(io.now() + days * DAY), state, psu, !existsSync(paths(io.home).revolut.store));
  save(paths(io.home).revolut.pending, { state, until: io.now() + 15 * 60_000, by });
  if (psuArg && psuArg !== conf(io).psuType) save(paths(io.home).revolut.conf, { ...conf(io), psuType: psuArg });
  return url;
}

/** The bank's code: the new session (every pocket you linked), then the lines. */
export async function revolutFinish(io: Io, code: string): Promise<{ ok: boolean; msg: string }> {
  const cfg = mainConf(io);
  if (!cfg) return { ok: false, msg: "revolut: no Enable Banking app yet; run: ksiegowosc bank link" };
  try {
    const s = await client(io, cfg).session(code);
    if (!s.accounts.length) {
      const msg = `revolut: the login gave no account; link the pockets in ${CP} first, then run: ${COMMAND}`;
      return rnote(io, msg), writeStatus(io, true), { ok: false, msg };
    }
    save(paths(io.home).revolut.session, s);
    rnote(io);
    await revolutFetch(io, true).catch((e) => io.log(`revolut: linked, but the first read failed: ${(e as Error).message}`));
    writeStatus(io);
    return { ok: true, msg: `Revolut linked until ${s.validUntil.slice(0, 10)}: ${s.accounts.map((a) => pocketOf(a).slice(BANK.length + 1)).join(", ")}` };
  } catch (e) {
    const msg = `revolut: the link failed (${(e as Error).message.slice(0, 120)}); run: ${COMMAND}`;
    return rnote(io, msg), writeStatus(io, true), { ok: false, msg };
  }
}

/** Waits for the bank's return: the server leaves eb-revolut-callback.json, or you paste the address you landed on. */
async function waitCode(io: Io, state: string): Promise<string> {
  const R = paths(io.home).revolut;
  let pasted: string | undefined;
  const offer = io.ask("If the page after Revolut does not say \"połączony\" or \"linked\", paste its address here: ");
  void offer.then((l) => (pasted = l || undefined));
  try {
    for (const end = io.now() + 15 * 60_000; io.now() < end; await io.sleep(1000)) {
      let q: Record<string, string | undefined> | undefined;
      if (existsSync(R.callback)) (q = readJ(R.callback)), rmSync(R.callback);
      else if (pasted) q = Object.fromEntries(new URL(pasted.replace(/^[^h]*/, "")).searchParams), (pasted = undefined);
      if (!q) continue;
      if (q.state !== state) { io.log("\nthat address is from another try; waiting"); continue; }
      if (!q.code) throw new Error(`Revolut said no: ${q.error_description ?? q.error}`);
      io.log("");
      return q.code;
    }
  } finally {
    offer.cancel();
  }
  throw new Error(`no answer from Revolut in 15 min; run \`${COMMAND}\` again`);
}

/**
 * `bank revolut [personal|business]`: the one login (2FA in the Revolut app). Twice at Revolut in all:
 * once in the control panel (restricted mode lists the accounts the app may read), once for the app's access.
 */
export async function revolutLinkCmd(io: Io, args: string[] = []): Promise<void> {
  const R = paths(io.home).revolut, psuArg = args.find((a): a is "personal" | "business" => a === "personal" || a === "business");
  if (!mainConf(io)) throw new Error("no Enable Banking app yet: run `ksiegowosc bank link` once (mBank); the same app serves Revolut");
  if (!conf(io).cpLinked) {
    open(io, CP);
    await io.ask(`Step 1 of 2, once: in ${CP} (opens now), on the app, click "Link accounts" (Activate by linking accounts):
Poland, Revolut, ${psuArg ?? conf(io).psuType ?? "personal"}; log in and confirm in the Revolut app; tick every pocket (PLN, EUR, USD, ...).
When the app lists the Revolut accounts under "Linked accounts", press Enter: `);
    save(R.conf, { ...conf(io), cpLinked: true });
  }
  const url = await revolutStart(io, "cli", psuArg), state = readJ(R.pending).state;
  io.log(`Step 2 of 2: Revolut opens now (${psuArg ?? conf(io).psuType ?? "personal"} login): confirm in the Revolut app. Access for up to 180 days, read-only.\n${url}`);
  open(io, url);
  let code: string;
  try { code = await waitCode(io, state); } finally { rmSync(R.pending, { force: true }); }
  const r = await revolutFinish(io, code);
  io.log(r.msg);
  if (!r.ok) throw new Error(r.msg);
  const st = session(io)!;
  io.log(`linked ${st.accounts.map((a) => mask(a.iban || "—")).join(", ")} until ${st.validUntil.slice(0, 10)}`);
}
