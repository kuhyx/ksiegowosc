# ksiegowosc keeps our books

This code does the books of our one-person firm.
It reads our data from the provider and checks it on its own.

## We only read data until go-live

The code sends, files and writes no real thing to the world.
We keep that rule until all of stage A works.
It holds until the gate checks pass, and until you say "go live".
Till then, the provider keeps the real books.

- The provider code (`tools/provider-export/src/client.ts`) sends GET to `api.provider.example/v3`, and no more.
- It blocks the `allow_correction` flag. The tests check each of these rules.
- The NBP code (`tools/provider-export/src/nbp.ts`) sends GET to `api.nbp.pl`, and no more.
- The JPK code (`tools/jpk-gate`) sends files to the MF test gate.
- It holds no link to the live gate.
- It sends a fake firm with fake data, never your books.
- The KSeF code (`tools/ksef-gate`) calls just the KSeF test host, `api-test.ksef.mf.gov.pl`.
- It turns down the `demo` host and the live host.
- A test scans the code for any other KSeF host.
- It sends one fake invoice from a firm we made up, never your books.
- The tool asks the provider for no PDF.
- A PDF of a draft can make the provider send that draft.
- The tool reads the KSeF XML of an invoice once KSeF has that invoice.
- This repo holds no live KSeF or JPK keys.
- It holds no live web links for them.
- The `pay` list sends no cash; you make each transfer at your bank.

## You run it like this

- The command `ksiegowosc` runs each tool from any folder.
- `ln -s ~/src/ksiegowosc/ksiegowosc ~/.local/bin/` puts it on the path.
- `ksiegowosc help` lists its jobs.
- In the repo, you may also run the long forms below.

```sh
./run.sh                                          # it adds what we need and shows the app
./phone.sh                                        # it puts the app on the phone (run it once)
./demo.sh                                         # it runs the test app on fake books (docs/demo.md)
bun install
bun test
bun tools/provider-export/src/cli.ts scope-check   # can the key do more than read?
bun tools/provider-export/src/cli.ts export        # it saves a snapshot in ~/.local/share/ksiegowosc/provider/<time>/
bun tools/provider-export/src/cli.ts due [days]    # it lists what we must file and pay, with the provider's sums
bun tools/provider-export/src/cli.ts pit36 [year]  # it works out the PIT-36 from the books
bun tools/provider-export/src/cli.ts pit28 [year]  # on ryczałt, it works out the form for the year (docs/ryczalt.md)
bun tools/provider-export/src/cli.ts pit36l [year] # on 19%, it works out the tax for the year (docs/liniowy.md)
bun tools/provider-export/src/cli.ts pay [days]    # it lists each transfer due: account, sum, tax fields
bun tools/provider-export/src/cli.ts zus-forms     # it lists the fields of the ZWUA and ZUA for a new scheme
bun tools/provider-export/src/cli.ts dra [month]   # it makes the ZUS DRA as a file for eZUS
bun tools/provider-export/src/pesel-cli.ts         # once: you type your PESEL for the DRA, and no one sees it
ksiegowosc pit-income                             # it reads the sum on an old PIT, for the JPK of a year
ksiegowosc pit11                                  # it reads the `PIT-11` you got into `tax.json` (docs/year-end.md)
bun tools/provider-export/src/cli.ts remind [days] # it shows a note for each row due soon or late
bun tools/provider-export/src/cli.ts check [month] [ok]  # it shows the jumps and the checks for a month
bun tools/provider-export/src/cli.ts wl [DATE]      # it checks the account of each big cost with the MF (docs/legal/biala-lista.md)
bun tools/provider-export/src/cli.ts odsetki 1170 2026-11-20  # it counts the interest on a late tax
bun tools/provider-export/src/cli.ts korekta ...    # it lists the steps for a fix, and drafts a note (docs/legal/korekty.md)
bun tools/jpk-gate/src/cli.ts send-fake [month]  # it sends a fake JPK to the MF test gate
bun tools/ksef-gate/src/cli.ts send-fake         # it sends a fake invoice to the KSeF test host
bun tools/backup/src/cli.ts init                 # it makes the backup key and turns on a backup each night
bun tools/test-month/src/cli.ts run [month]      # it sends a fake month to both test servers
bun tools/test-month/src/gate-cli.ts             # it shows if the code may keep the books alone
bun tools/invoice/src/cli.ts issue-test [zł]     # it prints a fake invoice that the KSeF test host took
bun tools/ksef-gate/src/cli.ts costs-fake        # it gets a fake cost bill from the KSeF test host
bun apps/server/src/main.ts                       # it starts the app's server for this PC
bun tools/legal-rag/src/cli.ts search <words>    # it finds the law on a point, with its source (docs/agent.md)
bun tools/bank/src/cli.ts import                 # it reads the last mBank CSV (docs/bank.md)
bun tools/bank/src/cli.ts report                 # it shows which tax, ZUS and invoice the bank shows paid
bun tools/bank/src/cli.ts spend                  # it shows where your cash goes, and hints to cut (docs/spending.md)
```

The file `~/.config/ksiegowosc/provider-api-key` (mode 600) holds the key.
We keep the code of the tax office in `~/.config/ksiegowosc/tax.json`.
That file also holds the first day of the firm.
And it holds what we pick for each year.
Each snapshot holds client data.
So we keep it out of the repo, in a mode 700 folder.

## Each part does one job

- `packages/domain` holds the pure tax math. It counts all sums in whole grosze (`money.ts`).
- `packages/xml` writes the KSeF and JPK files, and packs a JPK for the gate.
- `tools/jpk-gate` tries the whole send on the MF test gate.
- `tools/ksef-gate` tries the whole send on the KSeF test host (`docs/legal/ksef-test.md`).
- `tools/provider-export` reads the provider data. Next, it will run the shadow check each month.
- `tools/backup` locks a copy of the books each night (`docs/backup.md`).
- `tools/test-month` sends a fake month to both test servers (`docs/test-month.md`).
- `tools/invoice` makes our own invoices and their PDF (`docs/invoices.md`).
- `tools/ksef-gate costs-fake` gets our cost bills from KSeF (`docs/costs-ksef.md`).
- `tools/provider-export dra` makes the ZUS DRA for you to send in eZUS (`docs/dra-kedu.md`).
- `apps/server` shows the same sums as JSON on this PC (`docs/app.md`, `docs/app-paths.md`).
- `docs/passkeys.md` tells how a passkey guards the app on the PC and the phone.
- `docs/offline.md` tells how the phone app works with the PC off.
- `apps/app` shows them on screen, with Flutter, on the PC and the phone.
- `tools/legal-rag` holds the library of the tax agent, and its tools (`docs/agent.md`).
- `tools/bank` tests the books with the mBank history (`docs/bank.md`).
- `tools/bank` also shows where your cash goes (`docs/spending.md`).
- `ksiegowosc simulate` checks our tax code on sums with a known end (`docs/simulate.md`).
- `scripts/coverage-gate.ts` makes each commit wait for full test coverage (`docs/coverage.md`).
- `docs/ux-gaps.md` sets our app next to the provider app.
- `docs/files.md` sets the files from the provider next to what we make.
- `docs/push.md` tells how the note of each day gets to the phone.
- `docs/official.md` lists the sites of the state where you check each step.
- `docs/legal` holds the law notes.
- Each note gives the rule and its source in the law.
- Each note adds a test, and it lists the odd edge points.
- We write no code for a law till we write its note.

You can read the full plan in `~/.claude/plans/magical-waddling-turing-of-3691926f-c183-40cb-a883-30e456caa32b.md`.

## Licence

- The code is under the MIT licence (`LICENSE`).
