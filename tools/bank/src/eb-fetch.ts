// `bank fetch` and `bank unlink`: new lines over PSD2 through Enable Banking, and the end of the access (docs/bank.md).
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dropBalances, readBalances } from "./balance";
import { mask } from "./match";
import type { BankOp } from "./mbank";
import { type EbConfig, EbError, type EbSession, EnableBanking, daysLeft, freshFromApi, linkGone, toBankOp } from "./enable";
import { type Io, note, paths, readJ, save, settingsOf } from "./io";

/** The PSU headers: while you sit at the PC the bank counts no background read (PSD2 allows 4 a day). */
export async function psuHeaders(io: Io): Promise<Record<string, string>> {
  const ip = await io.fetch("https://api.ipify.org", { signal: AbortSignal.timeout(3000) }).then((r) => r.text()).catch(() => "");
  return { ...(/^[\d.:a-f]+$/i.test(ip.trim()) ? { "Psu-Ip-Address": ip.trim() } : {}),
    "Psu-User-Agent": "Mozilla/5.0 (X11; Linux x86_64) ksiegowosc", "Psu-Accept": "application/json" };
}

/** `bank unlink [NEXT]`: ends the access, moves the account's lines aside, forgets the bank (NEXT: the bank for the next link). */
export async function unlinkCmd(io: Io, next?: string): Promise<void> {
  const P = paths(io.home), EB = P.eb;
  if (!existsSync(EB.conf)) return io.log("no bank link");
  const cfg: EbConfig = readJ(EB.conf);
  if (existsSync(EB.session)) {
    const s: EbSession = readJ(EB.session);
    await new EnableBanking(cfg, readFileSync(EB.pem, "utf8"), io.fetch, io.now).end(s.sessionId)
      .catch((e) => io.log(`the bank had ended it already (${(e as EbError).code ?? (e as Error).message})`));
    rmSync(EB.session);
  }
  const store = existsSync(P.store) ? readJ(P.store) : undefined;
  if (store?.account) {
    const aside = join(P.bank, `ops-${store.account.slice(-4)}-${new Date(io.now()).toISOString().slice(0, 10)}.json`);
    renameSync(P.store, aside), io.log(`the lines of ${mask(store.account)} moved to ${aside}`);
  }
  rmSync(EB.note, { force: true }), dropBalances(P.balance);
  save(EB.conf, { appId: cfg.appId, redirectUrl: cfg.redirectUrl, cpLinked: cfg.cpLinked, ...(next ? { aspsp: next } : {}) });
  io.log(`${cfg.aspsp ?? "mBank"} unlinked; the key and the app stay${next ? `; next: ksiegowosc bank link (${next})` : ""}`);
}

/** New booked lines into ops.json. false when there is no link (then the CSV route stays). */
export async function fetchCmd(io: Io, quiet = false, psu?: Record<string, string>): Promise<boolean> {
  const P = paths(io.home), EB = P.eb, STORE = P.store;
  if (!existsSync(EB.conf) || !existsSync(EB.pem) || !existsSync(EB.session)) {
    if (!quiet) io.log("no bank link yet: run `ksiegowosc bank link` once");
    return false;
  }
  const cfg: EbConfig = readJ(EB.conf), s: EbSession = readJ(EB.session), left = daysLeft(s, io.now());
  const bank = cfg.aspsp ?? "mBank";
  const ended = (why: string) => {
    const line = `bank: ${why}; run: ksiegowosc bank link (a 2 minute login at ${bank})`;
    note(io, line);
    return false;
  };
  if (s.ended || left < 0) return ended(`the link to ${bank} ended on ${(s.ended ?? s.validUntil).slice(0, 10)}`);
  const acc = s.accounts.find((a) => a.iban === cfg.iban) ?? s.accounts[0]!;
  const store: { account?: string; ops: BankOp[] } = existsSync(STORE) ? readJ(STORE) : { ops: [] };
  if (store.account && store.account !== acc.iban) throw new Error(`the link is for ${mask(acc.iban)}, the stored lines for ${mask(store.account)}`);
  const last = store.ops.filter((o) => o.id.startsWith("eb-")).at(-1)?.date;
  const from = last ? new Date(Date.parse(last) - 7 * 86_400_000).toISOString().slice(0, 10) : settingsOf(io.home).firmStart;
  const eb = new EnableBanking(cfg, readFileSync(EB.pem, "utf8"), io.fetch, io.now, psu ?? (quiet || !io.stdinTTY ? {} : await psuHeaders(io)));
  let raw: any[];
  try {
    raw = await eb.transactions(acc.uid, from).catch(async (e) => {
      if (last || linkGone(e) || (e as EbError).status === 429) throw e; // the bank may refuse a long history: then the last 89 days
      io.log(`the bank refused history from ${from}; taking the last 89 days`);
      return eb.transactions(acc.uid, new Date(io.now() - 89 * 86_400_000).toISOString().slice(0, 10));
    });
  } catch (e) {
    if (linkGone(e)) return save(EB.session, { ...s, ended: new Date(io.now()).toISOString() }), ended(`${bank} ended the link early (${(e as EbError).code})`);
    if ((e as EbError).status === 429) return io.log(`${bank} allows only a few reads a day without you (PSD2); it tries again tomorrow`), false;
    throw e;
  }
  rmSync(EB.note, { force: true });
  const ops = raw.map(toBankOp).filter((o): o is BankOp => !!o);
  const fresh = freshFromApi(store.ops, ops);
  const all = [...store.ops, ...fresh].sort((a, b) => a.date.localeCompare(b.date));
  save(STORE, { account: acc.iban, ops: all });
  io.log(`${bank} ${mask(acc.iban)}: ${ops.length} booked lines from ${from}, ${fresh.length} new; ${all.length} in ${STORE}`);
  await readBalances(io, eb, bank, s.accounts, P.balance);
  if (left <= 14) note(io, `bank: the link to ${bank} ends in ${left} days; run: ksiegowosc bank link`);
  return true;
}
