# The accountant gets the count once you sign it

- You sign the count from 31 December on.
- The accountant must get it by the day the app shows.
- You sign it one way: with `podpis osobisty` (your ID card) in `mObywatel`.
- You do not use `podpis kwalifikowany`: there it is free for private use only, and the count is the firm's.
- For the tax office `podpis osobisty` counts the same as your hand (`art. 12d ustawy o dowodach osobistych`).
- On the PC you sign it with `podpis zaufany` on `moj.gov.pl`.
- The app draws no sign of yours.
- You may drop an old sign file: `~/.config/ksiegowosc/signature.png`.

## The app makes the count in December

- The app makes the count on its own in December.
- The step `Koniec roku > Spis` then shows it with no key.
- The step says you sign it from 31 December in `mObywatel`.

## You sign it on the phone

- From 31 December the step has the keys `PDF`, `Podpisz` and `Wyślij`.
- `PDF` shows the count in the app.
- You tap `Podpisz`, and then you tap `mObywatel`.
- The app puts the count in `Pobrane` (`Opener.kt`, `esign`).
- Then the app starts the `mObywatel` app.
- There you tap `Usługi > Podpis osobisty` and pick the file in `Pobrane`.
- You pick the count, sign it, and save the signed file.
- `mObywatel` puts it in `Pobrane`, with `_podpisany` at the end of its name.
- You go back to the app and tap `Wyślij` in the step.
- Then you pick the signed file.
- The app sends it to `POST /api/year-end/remanent/signed`.
- The server checks that the file holds a whole sign (`hasPades`).
- A copy that some PDF app saved again has a broken sign, so the server says no.
- It keeps it as `spis-z-natury-YYYY-12-31-podpisany.pdf` in `Dokumenty firmy`.
- Then it mails it to the accountant at once from your `Gmail`.
- The app then says the mail went, or why not.

## You sign it on the PC

- The web app shows the same key: `Podpisz`.
- You click it, and then you click `Zaufany`.
- That shows the `moj.gov.pl` page to sign a file.
- There you use your name and key for `gov.pl`.
- Then the `mObywatel` app on the phone asks you to let it through.
- You can not skip that step.
- You add the count from `Dokumenty firmy` and sign it.
- You save the signed file to `~/Downloads`.
- Back in the app, you click `Sprawdź` in the step.
- The server finds the signed file in `~/Downloads` (`adoptSigned`).
- It keeps it in `Dokumenty firmy` and mails it to the accountant at once.
- If the mail did not go, the list shows the cause at the top.

## The step keeps a key till the mail goes

- A count may have your sign but no mail yet.
- Then the step says so and shows the key `Wyślij`.
- That key calls the route `POST /api/year-end/remanent/send`.
- The step ends once the mail goes: `accountant.json` (`spis`) then holds its day.
- You do not tick it off: the mail does that.
- The mail goes also if you put the count in the office's own app too.
- Each send runs `sendSigned` in `remanent-send.ts`.
- Two sends at once share one mail, so only one mail goes.

## The 9:00 note names the count

- From 31 December the note of the day names the count.
- It says you sign it in `mObywatel` (`Koniec roku > Spis`).
- If the mail did not go, it names the key `Wyślij`.
- The note has no key of its own.
- The note shows the count each day till the mail goes.
- The step `Biuro` does not add the count to its mail.

## You keep this PC on

- This PC runs the server, and the server sends the mail.
- So you keep the PC on from 31 December till the count goes.
- The PC must keep its link to the net that whole time.
- The phone finds the server on the net (`books.example.com`, `docs/app.md`).

## The server sends the mail from your mail box

- The server sends the mail through `smtp.gmail.com:465` with `TLS` (`smtp.ts`).
- To log in, it takes the Google app key from `~/.config/gmail-mcp/account.json`.
- The mail holds the text of `spisMail` (`accountant.ts`) and the signed PDF.
- It sends the mail to the `email` in `accountant.json`.
