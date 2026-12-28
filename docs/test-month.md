# The tool sends a fake month to the test servers

## The plan sets a gate before we leave the provider

- Gate 3 says: run one whole month on the test servers first.
- That means each invoice of the month goes to the `KSeF` test host.
- We send the `JPK` of the month to the `MF` test gate.
- Each server must send back a good `UPO`.
- Our sums must match the provider's sums.

## One command does the month

```sh
bun tools/test-month/src/cli.ts run                       # it sends the month that just closed
bun tools/test-month/src/cli.ts run 2026-03               # it tests the month you pick
bun tools/test-month/src/cli.ts run 2026-03 --no-export   # it skips the fresh provider copy
```

- First it takes a fresh copy of the provider data.
- It writes nothing to the provider.
- It checks our `JPK` tax, `PIT-5`, `ZUS` and `KPiR` sums for the month.
- It puts each one next to the provider's sum.
- Then it makes fake data that keeps the shape of the month.
- It sends the month's invoices to the `KSeF` test host, in one session.
- It checks the `UPO` of each invoice, and the `MF` seal on it.
- It builds the `JPK` from the same fake books.
- It checks that the fake `JPK` sums like the real one.
- Then it sends the `JPK` to the `MF` test gate and checks the `UPO`.
- It ends with `ALL OK`, or it says which check failed.
- It keeps each file in `~/.local/share/ksiegowosc/test-month/<month>/<time>/`.
- `due` warns you from day 3 if last month has no good run yet.

## The tool sends no real data to a test server

- The tool makes a new fake `NIP` for our firm each run.
- Each client gets a fake name and a fake tax code.
- Each firm that sold us a cost gets a fake name and code too.
- The tool swaps the street, the line text, the note and the bank account.
- Each cost and each `KSeF` code gets a fake code of the right form.
- It keeps the dates, the sums, the rates and the count of rows.
- It keeps our own invoice codes, since they hold no names.
- A guard reads each file just before the send.
- It seeks each real name, tax code, street and account from the provider.
- It stops the send if it finds one.
- The log shows the count it found, not the text.
- A test proves that the provider's own file trips the guard.
- It also proves our fake files pass it.
- The clients reach the test hosts, and they block each other host.
- `docs/legal/ksef-test.md` and `docs/legal/jpk-bramka.md` show the lock.

## A good run passes each check

- Each sum matches the provider's.
- The `KSeF` test host gives each invoice a code and a `UPO`.
- The tool checks the `MF` seal on each `UPO`.
- The `MF` test gate gives a `UPO` for each `JPK`, with our check sum.
- A month with the import of a service has more rows in its `JPK`.
- The fake `JPK` must have the same rows and sums as the real one.

## One command shows the whole gate

```sh
bun tools/test-month/src/gate-cli.ts                   # it shows each point of the gate
bun tools/test-month/src/gate-cli.ts confirm pit36     # you sent our PIT-36 of the first year
bun tools/test-month/src/gate-cli.ts confirm bank      # the firm keeps a bank account
```

- It needs no net, and it reads the last provider copy.
- For each month it checks our `FA(3)` file, the `JPK` tax and `PIT-5`.
- It checks `ZUS`, `DRA` and `KPiR` too.
- It puts each one next to the provider's.
- Each good check makes a month clean.
- A month with no provider sum yet gets the mark `pending`.
- A month gets that mark if you must add data, like the `PESEL`.
- Point 1 needs 3 clean months in a row.
- Point 2 needs our `PIT-36` of the first year sent, by 30 April.
- You tap `Wysłałem PIT-36` in the app, or run `gate-cli.ts confirm pit36`.
- Point 3 reads the files that this tool writes.
- Point 4 reads the note of the last test of the backup.
- That test must be 40 days old or less, and it must lose no file.
- Point 5 asks if the firm still has a bank when the provider goes.
- An account that comes with the provider may end with it.
- Point 5 wants a bank on the invoices with no provider in its name.
- Or you say that you keep that account, with `confirm bank`.

## The app shows the way out of the provider, step by step

- `Kontrola` lists the gate as steps at the top (`apps/server/src/leave-route.ts`).
- The notice and the clean up then sit in the calendar below, by the day you can start them.
- The notice waits for the `PIT-36`, which opens on 15 February.
- Once the gate is open, the notice starts today, and the clean up two months on.
- Each page where you act shows a photo or a drawn screen, with the key in a red frame.
- Each step not done has `Krok po kroku`, with a photo or a drawn screen on each page.
- The photos come from public pages: the provider's help, e-Urząd Skarbowy, eZUS and KSeF.
- Behind a login, the page shows a drawn screen with the field to tap.
- Steps 1 to 5 are the points of the gate.
- The bank step opens the list `Zmiana konta firmowego`.
- Step 6 is the notice to the provider.
- The steps from 7 on are what you do once the provider is gone, each 15 minutes or less: take back `UPL-1`, take back `ZUS-PEL` (only when the provider files your `DRA`), cancel its `KSeF` certificate, close its bank account, close your account with it.
- The last of them gets its key once the others are done. An older `gate.json` with only `cleaned` counts as all done.
- The app notes the day of a key tap in `~/.config/ksiegowosc/gate.json`, as `gate-cli.ts confirm` does.
- Step 2 is the step `PIT-36 za YYYY` of `Koniec roku` (`apps/server/src/pit36-file.ts`), here as one step, not in its 3 parts.
- Its key `Wysłałem PIT-36` notes the day in `gate.json` too, for the first year.
- The other keys are `Złożyłem wypowiedzenie`, and `Zrobione` on each step after it.

## We file the PIT-36 ourselves

- A plan of the provider may not cover the yearly PIT.
- So the app fills our `PIT-36` and you send it in `Twój e-PIT`.
- It waits for two things: December closed (from 21 January) and each `PIT-11`, if another payer sends you one.
- Then it makes `PIT-36-YYYY.pdf` in `Dokumenty firmy`, on the MF's forms.
- `Krok po kroku` gives each sum to copy, page by page, as `Twój e-PIT` asks it.
- The tax office fills in the `PIT-11` and the advances paid; the guide says what to check.

## You give notice to the provider

- The terms of your provider set how you give notice and how long it runs.
- Then you revoke `UPL-1` with `OPL-1` in e-Urząd Skarbowy.
- If the provider sends your DRA, you revoke its `ZUS-PEL` in eZUS.
- You revoke the provider's KSeF cert in the KSeF app.
- If the provider gave you a bank account, you close it.
- Last, you close the provider account.
