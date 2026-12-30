// The login of a side link (side.ts): start, finish, and the command that waits for the bank's return.
import { randomBytes } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { mask } from "./match";
import { type Io, open, paths, readJ, save } from "./io";
import { CP, type SideBank, client, command, conf, mainConf, pocketOf, rnote, session, sideFetch, writeStatus } from "./side";

const DAY = 86_400_000;

/** Starts the login at the bank; the address to open. `by` "server": the server finishes it; "cli": the waiting command does. */
export async function sideStart(io: Io, b: SideBank, by: "server" | "cli", psuArg?: "personal" | "business"): Promise<string> {
  const cfg = mainConf(io);
  if (!cfg || !existsSync(paths(io.home).eb.pem)) throw new Error(`no Enable Banking app and key yet: run \`ksiegowosc bank link\` once (mBank), the same app serves ${b.name}`);
  const eb = client(io, cfg), m = await eb.bank(b.aspsp), psu = psuArg ?? conf(io, b).psuType ?? "personal";
  if (!m.psuTypes.includes(psu)) throw new Error(`${b.name} has no ${psu} login in Enable Banking (it has: ${m.psuTypes.join(", ")})`);
  const days = Math.min(180, Math.floor(m.maxSeconds / 86_400)), state = randomBytes(16).toString("hex");
  // The long history only on the first link (a bank can end a session when such a read is repeated).
  const url = await eb.start(m.name, new Date(io.now() + days * DAY), state, psu, !existsSync(paths(io.home).side[b.key].store));
  save(paths(io.home).side[b.key].pending, { state, until: io.now() + 15 * 60_000, by });
  if (psuArg && psuArg !== conf(io, b).psuType) save(paths(io.home).side[b.key].conf, { ...conf(io, b), psuType: psuArg });
  return url;
}

/** The bank's code: the new session (every pocket you linked), then the lines. */
export async function sideFinish(io: Io, b: SideBank, code: string): Promise<{ ok: boolean; msg: string }> {
  const cfg = mainConf(io);
  if (!cfg) return { ok: false, msg: `${b.name.toLowerCase()}: no Enable Banking app yet; run: ksiegowosc bank link` };
  try {
    const s = await client(io, cfg).session(code);
    if (!s.accounts.length) {
      const msg = `${b.name.toLowerCase()}: the login gave no account; link the ${b.unit}s in ${CP} first, then run: ${command(b)}`;
      return rnote(io, b, msg), writeStatus(io, b, true), { ok: false, msg };
    }
    save(paths(io.home).side[b.key].session, s);
    rnote(io, b);
    await sideFetch(io, b, true).catch((e) => io.log(`${b.name.toLowerCase()}: linked, but the first read failed: ${(e as Error).message}`));
    writeStatus(io, b);
    return { ok: true, msg: `${b.name} linked until ${s.validUntil.slice(0, 10)}: ${s.accounts.map((a) => pocketOf(b, a).slice(b.name.length + 1)).join(", ")}` };
  } catch (e) {
    const msg = `${b.name.toLowerCase()}: the link failed (${(e as Error).message.slice(0, 120)}); run: ${command(b)}`;
    return rnote(io, b, msg), writeStatus(io, b, true), { ok: false, msg };
  }
}

/** Waits for the bank's return: the server leaves eb-revolut-callback.json, or you paste the address you landed on. */
async function waitCode(io: Io, b: SideBank, state: string): Promise<string> {
  const R = paths(io.home).side[b.key];
  let pasted: string | undefined;
  const offer = io.ask(`If the page after ${b.name} does not say "połączono" or "linked", paste its address here: `);
  void offer.then((l) => (pasted = l || undefined));
  try {
    for (const end = io.now() + 15 * 60_000; io.now() < end; await io.sleep(1000)) {
      let q: Record<string, string | undefined> | undefined;
      if (existsSync(R.callback)) (q = readJ(R.callback)), rmSync(R.callback);
      else if (pasted) q = Object.fromEntries(new URL(pasted.replace(/^[^h]*/, "")).searchParams), (pasted = undefined);
      if (!q) continue;
      if (q.state !== state) { io.log("\nthat address is from another try; waiting"); continue; }
      if (!q.code) throw new Error(`${b.name} said no: ${q.error_description ?? q.error}`);
      io.log("");
      return q.code;
    }
  } finally {
    offer.cancel();
  }
  throw new Error(`no answer from ${b.name} in 15 min; run \`${command(b)}\` again`);
}

/**
 * `bank revolut | pko [personal|business]`: the one login (2FA in the bank's app). Twice at the bank in all:
 * once in the control panel (restricted mode lists the accounts the app may read), once for the app's access.
 */
export async function sideLinkCmd(io: Io, b: SideBank, args: string[] = []): Promise<void> {
  const R = paths(io.home).side[b.key], psuArg = args.find((a): a is "personal" | "business" => a === "personal" || a === "business");
  if (!mainConf(io)) throw new Error(`no Enable Banking app yet: run \`ksiegowosc bank link\` once (mBank); the same app serves ${b.name}`);
  if (!conf(io, b).cpLinked) {
    open(io, CP);
    await io.ask(`Step 1 of 2, once: in ${CP} (opens now), on the app, click "Link accounts" (Activate by linking accounts):
Poland, ${b.aspsp}, ${psuArg ?? conf(io, b).psuType ?? "personal"}; log in and confirm in the ${b.app}; tick ${b.tick}.
When the app lists the ${b.name} accounts under "Linked accounts", press Enter: `);
    save(R.conf, { ...conf(io, b), cpLinked: true });
  }
  const url = await sideStart(io, b, "cli", psuArg), state = readJ(R.pending).state;
  io.log(`Step 2 of 2: ${b.name} opens now (${psuArg ?? conf(io, b).psuType ?? "personal"} login): confirm in the ${b.app}. Access for up to 180 days, read-only.\n${url}`);
  open(io, url);
  let code: string;
  try { code = await waitCode(io, b, state); } finally { rmSync(R.pending, { force: true }); }
  const r = await sideFinish(io, b, code);
  io.log(r.msg);
  if (!r.ok) throw new Error(r.msg);
  const st = session(io, b)!;
  io.log(`linked ${st.accounts.map((a) => mask(a.iban || "—")).join(", ")} until ${st.validUntil.slice(0, 10)}`);
}
