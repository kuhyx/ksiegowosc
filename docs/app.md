# The app has a small server on this PC

## One command starts it

```sh
./run.sh                      # it builds the page, starts the server, and shows the app
bun apps/server/src/main.ts   # it starts just the server, on http://127.0.0.1:8787
```

- The server reads the last snapshot, as the command tools do.
- It sends nothing to any tax server.
- It takes calls just from this PC (`127.0.0.1`).
- A test checks the code for that rule.

## It gives JSON paths

- `docs/app-paths.md` lists each path the server gives.

## The app has five tabs

- `Start` shows what the provider shows on its first page.
- `Start` has two big keys: one makes a bill, one adds a cost.
- `Dodaj koszt` sends a file from the phone to the PC.
- A card shows the cash on the firm's bank account.
- With no bank link, the card shows no sum.
- It then names the one step: `ksiegowosc bank link` on the PC.
- After that, the 09:00 timer reads the bank, and the card shows the sum.
- A card shows the ZUS, PIT and VAT of last month.
- ZUS shows its parts too, as the provider does.
- Each one says `ZAPŁACONO`, or `Opłać do` and a day.
- We show a day one work day before the real one.
- A slow bank then does no harm.
- Until the provider books the month, a note says the sums may change.
- Once a sum is sure, a key `Zapłać` shows the transfer to make.
- The app makes no transfer: you type it in at the bank.
- `Start` lists the last three invoices; a tap shows one.
- That page has a key, `Wystaw podobną`.
- It fills a new invoice with the client, the line and the VAT.
- You set the two days and the price.
- The form counts the VAT and the sum.
- `Podgląd PDF` shows the invoice as the client will get it.
- `Wyślij do KSeF` sends it, after one more question.
- A box shows the `KSeF` host: the test one or the real one.
- Only you can flip the switch to the real one.
- `invoices.md` tells you how to flip it.
- A key at the top shows the sums of the year.
- It shows what you billed, your costs, and the gain.
- It shows the sums of each month, with a bar chart of them.
- A bar shows how far the year is from the next tax step.
- It picks the step of the form you use this year.
- The skala has a step at a gain of 120,000 zł.
- Ryczałt has health steps at 60,000 zł and 300,000 zł of sales.
- The 19% form adds 4% tax at a gain of 1,000,000 zł.
- Round keys at the top show the lists and the other parts.
- Two keys take you to the year before or after.
- `Przychody` lists each sale, and `Koszty` lists each cost.
- Each sale shows its paid mark and its due day.
- Each list puts the invoices of a month in one card.
- It shows the last month first.
- You can search a list and sort it by sum.
- Chips pick the sales still to pay.
- Chips also pick the ones with a KSeF code, or with none.
- Each invoice takes two lines, and a tap shows the rest of it.
- In this list, a sale has the same key to bill it again.
- `Koszty wg kategorii` shows the costs of each kind, with a bar.
- `Dokumenty firmy` lists the files of the firm on the PC.
- Each folder is a card, and a tap on it shows its files.
- So the screen fits the phone.
- A tap shows a PDF page by page, a shot, or a text file.
- The key `Zapisz plik` on top saves the file you see.
- On the PC, the browser puts it in `Pobrane`.
- On the phone, the app puts it in `Documents/ksiegowosc/Dokumenty` (or `ksiegowosc-2`: [the backup](backup.md) says why).
- So you can read an `XML` or a `PDF` in some other app.
- On the phone, a key sends a file from the phone to the PC.
- The sales list has a key, `Nowa faktura`, for a new invoice.
- They come from the last provider snapshot, so they just shadow the provider.
- A key in `Statystyki` shows `Co się bardziej opłaca`.
- `Terminy` lists what is due, two lines each.
- Each line says what it asks of you (`wyślij plik`, `zapłać`), and shows a sum only when there is one to pay.
- A tap opens its steps: the file to save, the page to send it on, the transfer with its copy keys and `QR` code.
- With 0 zł to pay there is no payment step, and a tax advance of 0 zł leaves the list.
- The month's `JPK` file comes from your accountant's e-mail (`apps/server/src/jpk-mail.ts`).
- The server looks for it in Gmail by itself, each 15 minutes (`apps/server/src/jpk-watch.ts`), then for a corrected file and for your own reply with the `UPO`.
- When you open the row, it looks for your reply at once. Once it is found, the month counts as sent, also in the daily note.
- A `UPO` among the files is enough to tick off the file and its sending.
- A new file goes to `Dokumenty firmy` and to `~/Downloads` on the PC, and gives a note (`docs/push.md`).
- The server keeps what it found in `~/.local/share/ksiegowosc/jpk-mail.json`.
- It takes the e-mail by the month in the file's name, as the subject of the e-mail may differ.
- The accountant may send it on their own, so the app just waits for it.
- If you send the `DRA` on your own, the `ZUS` row hands you the file that `ksiegowosc dra` wrote.
- Once your `UPO` is among the files, the step holds a ready e-mail to the accountant with it attached.
- `Przelewy` shows each transfer on one line.
- A tap shows all of one, with a copy key for each field.
- With the key `Kopiuj wszystko` you copy all the fields at once.
- On the PC, a ZUS transfer also shows a bank `QR` code.
- You scan it with the bank app on the phone.
- The phone does not show it, as it can't scan its own screen.
- A tax transfer has no `QR` code, and the app says why.
- The bank code has no field for the form and the month.
- With no form, the tax office may book the sum to some other tax.
- So for tax, you pick `Przelew podatkowy` in the bank and type the fields.
- The app shows no bank `QR` code: the phone can't scan its own screen.
- The app makes no transfer: you type it in at the bank.
- `Moja firma` shows those facts, each with a copy key.
- The app shows the PESEL as dots until you tap it.
- `Moja firma` has two keys for the lists of steps (`docs/year-end.md`).
- `Sprawdź u źródła` lists the sites of the state to check each step (`docs/official.md`).
- `Kontrola` is one list on one screen, with no bar on top (`GET /api/plan`).
- First come the steps left to leave the provider, with no heading (`docs/test-month.md`).
- The done ones hide; `Pokaż zrobione (3)` shows them, `Ukryj zrobione` hides them again.
- Then comes a timeline, left to right, from the first of this month (`lib/ui/plan_timeline.dart`).
- Each month has its line, and a red line marks today (`dziś 10.03`).
- Each row is a bar from the day you can start (today at the soonest) to the day it is due.
- A row with no due day runs on to the right, fading.
- Over the bar stand its name and its days: `do 5.03`, `15.02–30.04`, `od 15.02`.
- The rows come from `Koniec roku`, the next step of the bank move, the notice to the provider and the clean up after it.
- A tap on a row shows its whole step under the timeline; a second tap hides it.
- The daily note, on the PC and the phone, names each step of the timeline from its first day till it is done (`docs/push.md`).
- The phone puts the same steps and the days to pay in your own calendar app (`docs/push.md`).
- Above the list, the app shows only what is wrong: jumps of last month, or a month that differs from the provider.
- You pull the list down to load it again.
- It also loads again each time you open the tab and when the app comes back on screen, so a change on the server shows at once.
- The same page opens from the `Terminy` tab too (`PIT-36 (podgląd)`).
- It is the dry run of `pit36`, as the books stand (`GET /api/pit36`).
- It shows the sum to pay by 30 April, or the sum you get back.
- Then it shows the firm's part: revenue, costs, gain, social ZUS and PIT-5.
- Then it shows each step: the base, the tax and the advances.
- `Miesiące` shows the closed months, the running one and the guessed ones.
- The running month counts from the books once its invoice is in.
- A month with no invoice yet takes its sales from the rate in `contract.json`.
- With no rate, it takes the sales of the last closed month.
- It takes the costs of the last closed month too.
- It says when a PIT-11 from some other payer is not in `tax.json` yet.
- First it reads each new `PIT-11` in `~/Downloads` or from the phone.
- Till the end of the year, it shows how much a full IKZE would cut the tax.
- In December it shows this year, and later the year before.
- It files nothing: you still file the PIT in `e-Urząd Skarbowy`.
- The key `Formularz PDF` puts the same sums on the MF's own print forms.
- The server fills `PIT-36` and its `PIT/B` (`POST /api/pit36/pdf`).
- It takes the blank forms from `podatki.gov.pl` once and keeps them in `druki`.
- The MF forms have no fields to fill.
- So the server finds each box by its code, like `87.`.
- `pdftotext -bbox` gives where each box code and each mark sits.
- `Chromium` prints the sums on a clear page.
- Then `pdftk` lays that page on the form.
- The form takes your name, birth date and home from the `CEIDG-1`.
- The server puts the PDF in `Dokumenty firmy` as `PIT-36-YYYY-podglad.pdf`.
- Once December is closed and the `PIT-11` is in, it is `PIT-36-YYYY.pdf`, the one to send.
- Then the server makes it on its own, again whenever a sum moves (`pit36-file.ts`).
- A box then says what to know, and `Pokaż PDF` shows it page by page.
- For 2026 the MF has no new form yet, so it takes `PIT-36(32)`.
- The box says the codes of the new form may move.
- Once a day, the server reads the list of forms on `podatki.gov.pl`.
- It seeks a new `PIT-36` form for the same tax year.
- The box then names the day of that check, or the cause it failed.
- When a new form is out, the box says so and gives its link.
- The box codes of the new form then need a change in `pit36-form.ts`.
- You find that check in `apps/server/src/druk-check.ts`.
- You sign and file it; `e-Urząd Skarbowy` makes that the least work.
- `Co się bardziej opłaca` sets skala, 19% and ryczałt side by side.
- You type what you bill, your costs and your ZUS.
- You type them per month or per year.
- You pick the year and the ryczałt rate.
- A table shows the tax of each form and its health part.
- It also shows the sum and what you keep.
- The first row shows the form with the least cost.
- It also tells you the costs that make skala or 19% match ryczałt.
- A blank field takes the rates of your deal and the ZUS in `tax.json`.
- `Zapytaj` sends your point to the tax agent.
- The agent cites the act for each point.
- The tabs sit in a low bar at the foot, each icon with its name beside it.
- Each tab fits the screen of a phone, with no need to scroll.
- `test/fit_test.dart` checks that with the font of the phone.

## The phone app does its work with the PC off

- `docs/offline.md` tells what the phone keeps, and what waits for the PC.

## Passkeys guard each path

- `docs/passkeys.md` tells how a passkey guards each path, on the PC and on the phone.

## A note warns you of each due day

- Each day at 09:00, a timer runs `cli.ts remind`.
- It shows a note on the screen for each row due in 5 days.
- So each due day gets five notes, from 5 days to 1 day before.
- A row due in a day or less makes the note red.
- First it gets a new provider copy, if the last one is 20 hours old.
- So it knows what the provider already paid.
- It keeps each copy for good, and it drops none.
- It also shows each late row that you still must do.
- It warns you 14 days before the `KSeF` key ends (`docs/official.md`).
- It warns you of a letter in your `e-Doręczenia` box over its last 14 days, before the box deletes it.
- It takes the letters from `~/.local/share/ksiegowosc/ade-mail.json`, which the server fills from Gmail (`docs/year-end.md`).
- The timer makes up a missed day when the PC starts.
- `./run.sh` turns the timer on (`remind-install`).

## Flutter draws the screens

- `apps/app` holds the code, in Dart.
- The PC and the phone run the same code.
- On the PC, the server sends the web build of the page.
- `./run.sh` builds that page when its code has changed.
- Then it shows the page in a Chrome window of its own.
- It tries a few browsers of the Chrome kind, such as `chromium`.
- It skips a browser that fails at once, and it names that browser.
- With none left, it hands the page to `xdg-open`.
- That window keeps its own data in `~/.local/share/ksiegowosc/chrome-profile`.
- `Ctrl+C` or a closed window stops the server.
- But it does not stop the service from `phone.sh`.
- `KSIEGOWOSC_BROWSER` picks a browser, if you want one we do not find.
- Red marks a late row.
- Gold marks a row that you must do in 7 days.
- Pink marks a row where our sum and the provider's sum part ways.
- The server writes its texts in `en`, for the tools on the PC.
- The app shows them in `pl`, by `apps/app/lib/pl.dart`.
- It shows a text that it does not know as it came.
- `apps/app/test/server_texts.json` holds one text of each kind.
- Two tests on the PC check the texts that the server writes.
- A test of the app checks that each text comes out in `pl`.

## The page loads no code from other hosts

- The build holds its own fonts and its own `CanvasKit` (`--no-web-resources-cdn`).
- So the page rules (`CSP`) let it load files just from this server.
- `'wasm-unsafe-eval'` lets `CanvasKit` run, but `eval` stays off.
- Flutter adds its own style tags, so the rules let those in.
- A test in `static.test.ts` checks these rules.

## The phone finds this PC by its web name

```sh
KSIEGOWOSC_PUBLIC_HOST=books.example.com PUBLISH_CADDY_SITE=/path/to/helper ./phone.sh
```

- It sets up the server, the proxy `Caddy`, and the app on the phone.
- `KSIEGOWOSC_PUBLIC_HOST` is the public name of this PC.
- `phone.sh` puts it in the service and in the app.
- `PUBLISH_CADDY_SITE` is your script, run as `script NAME PORT`, that adds the name to `Caddy`.

- The phone needs no other app.
- It needs no `VPN` and no `WireGuard`.
- So the phone must find this PC on the net.
- A reverse proxy on this PC sends the public name (here `books.example.com`) to the server.
- The router sends port 443 to this PC.
- So no firm sees the data on its way.
- The server still takes calls just from `127.0.0.1`.
- `phone.sh` makes the server a user service.
- So it serves the phone with no window, too.
- The whole net can now see the sign in page.
- But you need a passkey to see the data.
- From the net, no one can add the first passkey.
- With no passkey yet, `./phone.sh` also prints a code for the phone.
- So the phone can get the first passkey.
- `./phone.sh code` prints a new code.
- Just this PC gets that code, and just while it has no passkey.
- `KSIEGOWOSC_PUBLIC_HOST=""` turns the web name off.
