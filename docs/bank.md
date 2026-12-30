# The bank tool reads your bank history

## mBank gives the history in three forms

- The web app of mBank gives a CSV file of the history, for free.
- You get it this way: `Historia`, then pick the dates, then `Eksport`, then `CSV`.
- Some firm plans name the path `Płatności`, `Historia`, `Zestawienie operacji`.
- The file name holds the end of the account, the day and the hour.
- A firm account can get `MT940` files too.
- But mBank takes a fee of about `50 zł` each month for them.
- A PDF of the account suits your eyes, not a tool.
- So the tool reads the CSV, and you pay no more fees.

## The CSV has a few odd bits

- At the top, the file lists the bank, the account and the sums.
- Then a row of names, each with a `#`, starts the table.
- A `;` splits the fields.
- A `,` splits the zł from the grosze.
- A space splits each three digits, as in `1 230,00`.
- mBank writes the file in the code page `Windows-1250` or in `UTF-8`.
- The tool reads both.
- The tool finds each field by its name.
- So a new field does not break it.
- It reads both the firm table and the plain one.

## The tool can get the lines from mBank with no file

- mBank has no `API` for one user like you.
- By the `PSD2` law, the bank must show your lines to some firms.
- One such firm is `Enable Banking`, and it costs nothing for your own accounts.
- In that mode, its app sees only the accounts you link.
- And only you use it.
- It reads the lines and the sum, and it can not pay.
- The tool keeps a list of the calls it may make.
- Each call on that list reads data, and none pays.
- It stops any other call, such as a payment, before it leaves this PC.
- A test checks this list.
- You set it up once, in about 5 minutes:

```sh
ksiegowosc bank link
```

- The tool starts the `Enable Banking` page, and it lists each step.
- You make an app there, and a key file lands in `~/Downloads`.
- The tool takes that key to `~/.config/ksiegowosc/enablebanking.pem`.
- You link the account there, with your mBank sign in.
- The mBank app on the phone asks you to say yes.
- Then the tool starts the mBank sign in again, for the tool.
- mBank sends you back to `https://books.example.com/bank/callback`.
- `books.example.com` stands for your public name: set it in `KSIEGOWOSC_PUBLIC_HOST`.
- The server on this PC takes the code there.
- It gives the code to the tool.
- The right to read lasts up to 180 days.
- Then you run `bank link` again.
- The tool warns you 14 days before the end.
- Each day at 09:00 the timer gets the new lines (`bank fetch`).
- `bank import` gets them too, and needs no file then.
- Before the link, `bank import` still reads a `CSV` file.

## The tool links a second bank, Revolut

- The tool gets your Revolut lines in the same way as mBank.
- It takes the same app and the same key.
- It makes a new link, and it does not touch the mBank link.
- The tool reads each pocket of Revolut: `PLN`, `EUR`, `USD` and more.
- Each line tells its pocket and its currency.
- The tool keeps the lines in `~/.local/share/ksiegowosc/bank/revolut.json`.
- It can read the lines, and it can not pay.
- You set it up once, with the Revolut app on your phone:

```sh
ksiegowosc bank revolut
```

- Step 1 shows you the page `https://enablebanking.com/cp/applications`.
- There you click "Link accounts", and you pick Poland and Revolut.
- You tick each pocket, and you say yes in the Revolut app.
- You must do this, since the free mode sees the linked accounts only.
- Step 2 starts the Revolut sign in for the tool.
- Step 2 asks you to say yes in the Revolut app again.
- Revolut sends you back to `https://books.example.com/bank/callback`.
- The right to read lasts up to 180 days.
- A link can do step 2 for you, on the phone or on the PC.
- You may use `https://books.example.com/bank/revolut/start?k=TOKEN` for it.
- You find `TOKEN` in the file `~/.config/ksiegowosc/revolut-link-token`.
- The server on this PC ends the link.
- A wrong `TOKEN` gets the code 403.
- You type `bank revolut business` for a firm sign in.
- At 09:00 each day, the timer reads Revolut too.
- A fault at Revolut does not stop the mBank part.
- The file `revolut-status.json` holds your next step, for any tool that reads it.
- After the lines, the tool asks for the sum on each linked account.
- It keeps the sums in `main-balance.json` and `revolut-balance.json`, each with its time.
- The tool writes the day's note in `~/.local/share/ksiegowosc/revolut/note.txt`.
- The tool warns you 14 days before the end.

## The tool links PKO Bank Polski too

- PKO works in the same way as Revolut, with its own link.
- It does not touch the mBank link or the Revolut link.
- Do not type `bank link PKO`: that puts PKO in the place of mBank.
- The tool can read the lines, and it can not pay.
- You set it up once, with the IKO app on your phone:

```sh
ksiegowosc bank pko
```

- In step 1 you pick Poland and `PKO Bank Polski`, and you tick each account.
- In step 2 you sign in to PKO for the tool, and say yes in the IKO app.
- The tool keeps the lines in `~/.local/share/ksiegowosc/bank/pko.json`.
- The file `pko-status.json` holds your next step.
- With no PKO link, the tool does not speak of PKO at all.

## The bank can stop the link

- A bank may stop a link soon after a long read.
- Lines from before the last 90 days take such a read.
- So the tool gets those old lines only at the first link of each account.
- Each next link gets the new lines only.
- The bank lets a tool read 4 times a day when you are not there.
- So `link`, and `fetch` by hand, send your `IP` and your browser name.
- Then the bank knows that you are there.
- The timer reads the bank once a day, so it never hits the cap.
- When the bank stops the link, `fetch` tells you, with no crash.
- It writes one line to `~/.local/share/ksiegowosc/bank/note.txt`.
- The note of each day shows that line until you run `bank link`.

## You link the bank once more on the phone

- The bank ends the right to read after 180 days at most.
- Then the bank wants you to sign in once more.
- The app shows this on `Start`, 14 days before the end.
- You tap `Połącz`, and the app says what the bank wants.
- The key `Otwórz stronę banku` shows the page of the bank on the phone.
- You sign in there, and the bank sends you back to this PC.
- The server takes the code and gets the new lines at once.
- The page then tells you `Bank połączony`.
- So you need the PC only for the first link of each bank.
- The server keeps the same account, and the same read-only list of calls.
- The sign in may give a new account: the server then keeps no change.
- It writes a note for you in that case.

## The firm may keep its money in another bank

- You may pay tax and ZUS from an account other than your own `mBank` one.
- The report needs the lines of that account.
- You link a bank by the name that `Enable Banking` gives it.
- First, you link that account on the `Enable Banking` site.
- Then you run this line:

```sh
ksiegowosc bank link ExampleBank
```

- `ExampleBank` stands for the name of your bank.
- The tool says what the page of the bank asks of you; some banks show a code on the page.
- The app on the phone shows the sum on the account from these lines.
- The tool keeps the lines of one account only.
- So it moves the lines of the old account to a file `ops-NNNN-DATE.json`.
- It keeps that file in the same folder, so you lose no line.
- With no bank name, `bank link` links the last bank once more.
- `bank unlink ExampleBank` ends the old link and moves its lines too.
- Then the next `bank link` picks `ExampleBank`.

## A bank may turn down the link

- A bank page may send back `access_denied`.
- Then the tool has no lines of that account.
- The app then shows no sum and no bank line on `Start`.
- It shows the line again for a bank that you link on the PC.

## The provider's bank account may end with the provider

- Some providers give you a bank account with the paid plan.
- Such an account ends when you stop paying.
- So you need a firm account in a bank of your own first.
- The app shows the same steps in `Moja firma`, `Zmiana konta firmowego` (`docs/bank-switch.md`).
- One command leads you through each step:

```sh
ksiegowosc bank switch                 # it shows each step, and starts the next one
ksiegowosc bank switch NUMBER          # you give it the new account
ksiegowosc bank switch told            # you sent the note to your client
```

- Step 1: you start a firm account, at mBank or a bank you like.
- Step 2: you add the account in `CEIDG`, on `biznes.gov.pl`.
- `CEIDG` sends it on to the tax office, and the white list shows it.
- The tool asks the white list each time, so it sees this step.
- Step 3: the tool writes a note to your client, with the new `IBAN`.
- It puts the note on the `xclip` board, and you send it.
- Step 4: you link the new bank here, with `bank link`.
- Step 5: you add the account in the provider's settings for invoices.
- You make it the one that goes on each invoice.
- The tool reads the last invoice that it got from the provider.
- That invoice may name the new account: then the tool ticks step 5.
- Each invoice of the provider shows the bank and the account, by the date to pay.
- The tool keeps the account in `~/.config/ksiegowosc/company.json`.
- Our own invoices must take the account from there.
- So far our tool makes test invoices only, with a fake account.
- You pay tax and ZUS from it, with no other change.
- The tax office and ZUS give their own account codes.
- Point 5 of the gate (`docs/test-month.md`) needs this step.
- You close the provider account last, when you leave the provider.
- Then the bank sends you the rest.

## You load a file in one step

```sh
bun tools/bank/src/cli.ts import             # it takes the last mBank CSV in ~/Downloads
bun tools/bank/src/cli.ts import a.csv b.csv # it takes the files you name
```

- The tool may find no file from the last 12 hours.
- Then it starts mBank in the web app.
- You save the `CSV` there: `Historia`, `Eksport`, `CSV`.
- The tool waits up to 15 minutes for the file in `~/Downloads`.
- Then it loads the file at once.
- The tool keeps a copy of each file in `~/.local/share/ksiegowosc/bank/raw/`.
- It adds each new line to `~/.local/share/ksiegowosc/bank/ops.json`.
- Two files may share some days, and the tool still keeps each line once.
- The tool skips a file of a second account.
- So the tool keeps the lines of one account only.
- The backup takes this folder each night, like the books.
- The tool reads files on this PC, and sends no data out.

## The report tests the books with the bank

```sh
bun tools/bank/src/cli.ts report [YYYY-MM]
bun tools/bank/src/cli.ts sums
```

- The report reads the last provider snapshot and the bank lines.
- It finds each transfer to the tax account, from the `/OKR/` and `/SFP/` fields.
- It finds each transfer to your ZUS account, by the sum and the day.
- It ties each to its due: the PIT, the VAT or the ZUS.
- It finds the invoice of each sum that came in.
- First, it seeks the code of the invoice in the title.
- With no code, it takes the invoice with the same sum.
- A client may pay the same sum each month.
- So it picks the invoice that the provider marks paid near that day.
- It warns you when a sum and the books do not match.
- It warns you when you paid late, since you then owe interest.
- It warns you when a due of those dates has no transfer.
- It warns you when the provider and the bank do not match on an invoice.
- It hides each long run of digits, so no NIP or account shows.
- It ends with code 1 when it warns, so a script can see it.
- `sums` lists the money in and out per month.

## You get a new file each month

- The month check asks if the bank and the books match.
- So you get the CSV of last month in the first week.
- Then you run `import` and `report` before you file.
