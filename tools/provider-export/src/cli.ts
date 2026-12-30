#!/usr/bin/env bun
// provider-export: read-only copy of the provider account.
//   bun tools/provider-export/src/cli.ts scope-check   is the key read-only?
//   bun tools/provider-export/src/cli.ts export [dir]  snapshot into a private folder
//   bun tools/provider-export/src/cli.ts due [days]    what to file and pay, ours vs the provider's (no API call)
//   bun tools/provider-export/src/cli.ts pit36 [year]  PIT-36 dry run from the books (no API call); pit28 on ryczałt, pit36l on 19%
//   bun tools/provider-export/src/cli.ts pay [days]    the transfers for the open dues (no API call)
//   bun tools/provider-export/src/cli.ts zus-forms     what to put on the ZWUA and ZUA when the scheme changes
//   bun tools/provider-export/src/cli.ts remind [days] fresh snapshot if old, desktop and phone note for what is due in 5 days; remind-install: daily timer
//   bun tools/provider-export/src/cli.ts note-test       a test note for the phone app (phone-note.ts); it shows within hours
//   bun tools/provider-export/src/cli.ts dra [YYYY-MM] the ZUS DRA as a KEDU file to import into eZUS (no API call)
//   bun tools/provider-export/src/cli.ts odsetki ... | korekta ...  interest and the correction playbook (korekta.ts)
//   bun tools/provider-export/src/cli.ts check [YYYY-MM] [ok]  alerts and the checklist for a closed month (check.ts)
//   bun tools/provider-export/src/cli.ts forms [YEAR] [COSTS]  skala, 19% or ryczałt at the contract's rates (contract.ts)
//   bun tools/provider-export/src/cli.ts archive [dir] | archive-manual [min]  full copy of the provider account (archive.ts)
import { saveCostNumbers } from "./cost-numbers";
import { readToken } from "@ksiegowosc/xml/ksef-live";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Cli, type CliDeps, cliDefaults } from "./cli-deps";
import { check, dra, due, pay, pit28or36l, pit36, remind } from "./cli-books";
import { formsCmd } from "./contract";
import { scopeCheck } from "./export";
import { korekta, odsetki, whoFrom } from "./korekta";
import { zusFormsGuide } from "./pay";
import { TIMER_UNITS } from "./remind";
import { wlCandidates, wlCheck } from "./wl";
import { readJson } from "./snapshot";
import { readSnapshot } from "./provider";

const USAGE = "usage: cli.ts scope-check | export [dir] | archive [dir] | archive-manual [min] | due [days] | pit36 [year] | pit28 [year] | pit36l [year] | pay [days] | zus-forms | dra [YYYY-MM] | remind [days] | remind-install | note-test | check [YYYY-MM] [ok] | forms [YEAR] [COSTS] | wl | odsetki AMOUNT DUE [PAID] [zus|reduced|raised] | korekta KIND FORM PERIOD DUE AMOUNT [PAID] [draft] [REASON]";

/** One command; the exit code. Errors are thrown (bun prints them and exits 1). */
export async function run(argv: string[], over: Partial<CliDeps> = {}): Promise<number> {
  const c = new Cli({ ...cliDefaults(over.home), ...over }), d = c.d, log = d.log;
  const [cmd, arg] = argv, args = argv.slice(1);
  switch (cmd) {
    case "scope-check": {
      const r = await scopeCheck(d.client());
      for (const s of r) log(`${s.ok ? "yes" : "no "}  ${s.scope}${s.needed ? "" : " (not needed)"}`);
      log("Write scopes are not probed (that would need a write). This tool only ever sends GET.");
      return r.every((s) => s.ok || !s.needed) ? 0 : 1;
    }
    case "archive": case "archive-manual":
      await d.archive(cmd, arg, d.client, c.settings().firmStart, { home: d.home, now: d.now, log, which: d.which });
      return 0;
    case "export": {
      const out = arg ?? join(c.data, c.stamp());
      await d.exportAll(d.client(), out, (m) => log(m));
      await saveCostNumbers(out, readToken(join(d.home, ".config/ksiegowosc/ksef-read-token")), () => c.settings().firmStart, d.now(), log);
      log(`saved to ${out} (mode 700; client data, never commit it)`);
      return 0;
    }
    case "due": await due(c, arg); return 0;
    case "pit36": await pit36(c, arg); return 0;
    case "pit28": case "pit36l": await pit28or36l(c, cmd, arg); return 0;
    case "pay": await pay(c, arg); return 0;
    case "zus-forms": log(zusFormsGuide(c.settings(), c.today())); return 0;
    case "dra": await dra(c, arg); return 0;
    case "remind": await remind(c, arg); return 0;
    case "check": await check(c, args); return 0;
    case "forms": {
      const s = c.settings();
      log(formsCmd(args, s.firmStart, s.sickness, c.today(), c.contract));
      return 0;
    }
    case "wl": {
      const dir = c.snapshot();
      const on = arg; // the day the transfer is ordered (art. 22p); default: the invoice date
      if (on && !/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new Error("usage: cli.ts wl [YYYY-MM-DD]");
      const xs = wlCandidates(readJson(dir, "costs.json"));
      if (!xs.length) log("no cost over 15,000 zł: the Biała lista check is not needed");
      for (const x of xs) {
        if (!x.account) { log(`${x.number} ${x.date}: over 15,000 zł but the provider holds no account; check it by hand`); continue; }
        const r = await wlCheck(x.nip, x.account, on ?? x.date, d.fetch);
        log(`${x.number} ${x.date}: ${r.onList ? "on the list" : "NOT on the list: report ZAW-NR"} (request ${r.requestId})`);
      }
      return 0;
    }
    case "odsetki": log(odsetki(args, c.today())); return 0;
    case "korekta": {
      const today = c.today(), dir = c.latest();
      const account = dir ? readSnapshot(join(dir, "account.json")) : {};
      const r = korekta(args, today, whoFrom(account, c.settings().taxOfficeName));
      log(r.text);
      if (r.draft && r.name) {
        const out = join(c.share, "korekty");
        mkdirSync(out, { recursive: true, mode: 0o700 });
        const file = join(out, r.name);
        writeFileSync(file, r.draft, { mode: 0o600 });
        chmodSync(file, 0o600);
        log(`saved to ${file}`);
      }
      return 0;
    }
    case "note-test": // a new id each time, so the phone shows it on its next check
      log(d.note({ title: "Księgowość: test", body: "Powiadomienia z komputera działają.", urgent: false }, d.now().toISOString()));
      return 0;
    case "remind-install": {
      const dir = join(d.home, ".config/systemd/user");
      mkdirSync(dir, { recursive: true });
      for (const [name, unit] of Object.entries(TIMER_UNITS)) writeFileSync(join(dir, name), unit(d.repo, d.execPath));
      d.spawn(["systemctl", "--user", "daemon-reload"]);
      const r = d.spawn(["systemctl", "--user", "enable", "--now", "ksiegowosc-remind.timer"]);
      log(r.exitCode === 0 ? "daily reminder on (09:00, catches up after the PC was off)" : r.stderr.toString());
      return 0;
    }
    default:
      d.err(USAGE);
      return 2;
  }
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
