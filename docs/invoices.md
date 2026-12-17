# We make our own invoices

## The tool gives each invoice its code

- The provider counts the invoices it makes each month, like `1/07/2026` and `2/07/2026`.
- Our tool picks the code that comes after the provider's last code that month.
- A gap or a code we used twice stops the tool.

## Each invoice gets a `QR` code

- The `KSeF` docs set the link in `kody-qr.md`.
- The link holds our `NIP` and the day we made the invoice.
- It also holds the `SHA-256` of the `XML` file that we sent.
- A scan of the code finds the invoice in `KSeF`.
- We print the `KSeF` code right in the box of the `QR` code.
- We print the word `OFFLINE` there till `KSeF` gives us a code.
- Till we leave the provider, the link names the test host.

## One command makes a test invoice

```sh
bun tools/invoice/src/cli.ts issue-test 10000  # it sends a fake invoice for 10,000 zł
```

- It takes the next code and builds the `FA(3)` file with fake data.
- It sends the file to the `KSeF` test host and checks the `UPO`.
- It prints the `PDF` with the `QR` code and the `KSeF` code.
- A test reads the `PDF` back, and it reads the `QR` code too.
- The first run on `2026-12-07` got code `1/12/2026` and a `KSeF` code.

## The app sends an invoice to `KSeF`

- `Wystaw podobną` fills the form from a past sale.
- You set the two days, the line and the price.
- `Podgląd PDF` shows the `PDF` the client will get, with a big mark on it.
- A `Chromium` kept open prints it (`keptPrinter` in `cdp.ts`), so it shows in about a tenth of a second.
- The server starts it when you open the form, and stops it after 15 minutes with no print.
- If it fails, a new `Chromium` prints it, as before.
- `Wyślij do KSeF` asks once more, and then it sends the invoice.
- A box on the form shows the `KSeF` host.
- Till you turn the real one on, the tool picks the test host.
- There it sends fake data, and it puts the files in `share/invoice-test`.
- The real one puts each invoice in its own folder in `share/invoices`.
- That folder holds the `XML`, the `UPO`, the `PDF` and a short `JSON` note.
- If `KSeF` never took the invoice, the tool frees its code.

## Only you can flip the switch to the real `KSeF`

```sh
ksiegowosc go-live ksef      # it asks you twice, and it takes the KSeF key
ksiegowosc go-live off ksef  # it turns the test host back on at once
ksiegowosc go-live status    # it shows which one is on
```

- The law sees each invoice on the real `KSeF` at once.
- You can't take it back, you can only fix it with a new one.
- So only you, at your own PC, can flip the switch.
- A script or Claude can't turn it on.
- It checks the seller in `company.json` first.
- Then it asks two times if you are sure.
- You type the `KSeF` key, and the screen does not show it.
- It logs in to the real `KSeF` with it, and it sends no invoice.
- Only if that works does it turn the switch on.

## A key to read lets the app check `KSeF`

```sh
ksiegowosc ksef read-key      # it takes a key that only reads
ksiegowosc ksef read-key off  # it drops that key
ksiegowosc ksef status        # it shows both keys
```

- This key sends nothing, so `go-live` does not take it.
- `go-live` holds just the switch that sends invoices.
- You make that key in `Aplikacja Podatnika`, with the right to view invoices.
- The tool does the rest of the work for you.
- First, it checks the text you last copied for a key.
- If not, the tool loads the page of `Aplikacja Podatnika` for you.
- It lists the four clicks that make the key.
- It sees the key as soon as you copy it.
- You may also paste the key at its prompt.
- It turns down a key of some other firm.
- It asks the real `KSeF` for your invoices with the key.
- It keeps the key only if `KSeF` sends that list.
- It saves the key in `ksef-read-token`, and it wipes what you copied.
- It shows the count of invoices in `KSeF`, and the day the key ends.
- `KSeF` ends a key after 90 days, or after one year at most.
- The app warns you 14 days before the key ends.
- It leaves the switch off, so the app sends no invoice.
- Then `Sprawdź u źródła` shows your invoices in the real `KSeF`.
- It looks back 90 days, and it names each invoice that `KSeF` lacks.
- Then you must stop the provider's link to `KSeF`.
- If you don't, `KSeF` gets the same sale two times.
- The provider's books don't see the invoices we send.
- The provider still makes the tax sums, so you must add each invoice there.
