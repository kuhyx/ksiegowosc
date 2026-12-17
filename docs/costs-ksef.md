# We get our cost bills from KSeF

## The tool finds the bills

- Each bill we pay holds our `NIP` in its buyer part (`Podmiot2`).
- The tool asks `KSeF` for each such bill in a span of days.
- It calls `POST /invoices/query/metadata` with `Subject2`.
- It sorts the bills by the day `KSeF` stored them (`PermanentStorage`).
- It reads the list page by page.
- `KSeF` may cut a long list short.
- Then the tool asks once more, from the last day it got.
- Each ask spans 90 days at most. `KSeF` lets us ask for up to 100.
- The `KSeF` docs give these steps in `pobieranie-faktur/pobieranie-faktur.md`.

## The tool checks each file

- It gets each `XML` file with `GET /invoices/ksef/{ksefNumber}`.
- It checks that each file has the `SHA-256` from the `KSeF` list.
- It checks that the sums and the code match the `KSeF` list too.
- It also checks the `NIP` of the firm that sent the bill.

## The tool puts the bill in our books

- The code in `packages/xml/src/fa3-read.ts` turns each good bill into a `Purchase`.
- We count the bill as ours on the day `KSeF` gave it its code.
- The `KSeF` docs say so in `tryby-offline.md`, as does `art. 106na ust. 3` of the `VAT` act.
- That day sets the first month for its `VAT` (`art. 86 ust. 10b pkt 1`).
- The tool takes a plain bill (`RodzajFaktury` `VAT`) in `PLN`.
- The firm on the bill needs a home in Poland.
- It takes sums at 23, 8 or 5 %, at 0 % in Poland, or free of tax.
- Any other bill stops the tool.
- So a fix (`KOR`) or a bill in `EUR` stops it.
- A bill where the buyer owes the `VAT` (`P_13_10`) stops it too.
- For such a bill, the tool shows a note. You then put it in the books by hand.
- A wrong buyer `NIP` stops the tool.
- A bad sum on a bill stops it too.

## One command tries it on the test host

```sh
bun tools/ksef-gate/src/cli.ts costs-fake   # it gets a fake cost bill from the KSeF test host
```

- It makes up two `NIP` codes: one firm sells, the other plays us.
- The firm sends a bill for 123.45 zł plus 23 % `VAT` to the `KSeF` test host.
- Then "we" log in, find the bill in our list, and get it.
- The run checks our file. It must match the file the firm sent.
- It also checks that the sums come out right.
- The first run on `2026-12-07` found the bill on the first ask.
- Till we leave the provider, the tool calls just the test host.
- So the provider still keeps our real bills.

## We still need two things

- For real bills, the tool needs a sign in with our real `NIP`.
- We set that up when we leave the provider.
- Late at night, the `KSeF` code may hold the day in `UTC`.
- We have not seen such a case yet.
