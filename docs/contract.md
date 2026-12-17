# The tool reads the deal with your client

## One file holds the deal

- We keep the deal in `~/.config/ksiegowosc/contract.json`.
- It names the client and the rate for each month.
- Each rate names its source, like `Exhibit A` or `Amendment One`.
- A new rate gets a new line with the month it starts.
- We keep the scan of the deal in `~/.local/share/ksiegowosc/documents`.
- The backup takes that folder too.

```json
{ "client": "Client Inc.", "rates": [{ "from": "2026-06", "net": "10000", "source": "Exhibit A" }] }
```

## The tool holds each invoice up to the rate

- The tool adds up the net of the invoices for each month of work.
- It warns you when that sum and the rate part ways.
- It warns you when a past month has no invoice.
- In the last three days of a month, it tells you what to bill.
- The note of each day shows these lines, so you see them in time.
- The command `check 2026-12` shows them for that month.
- The test invoice takes the rate of the month, too.
- The app's `PIT-36` takes the rate for a month with no invoice yet.

## The tool sets the three tax forms side by side

```sh
bun tools/provider-export/src/cli.ts forms 2027        # it takes the rates for next year
bun tools/provider-export/src/cli.ts forms 2027 3000   # it takes 3,000 zł of costs too
```

- It sets skala, the flat `19%` and ryczałt at `12%` side by side.
- Ryczałt takes `12%` for code work, like `PKWiU 62.01`.
- Each form shows the tax, the health part and the sum.
- It counts social ZUS by your ZUS plan for each month.
- Skala takes a health part of `9%` of the gain.
- The flat tax takes `4.9%`, and you take it off up to a cap.
- Ryczałt takes a fixed health part for each band of sales.
- You take half of that part off the sales.
- The tool keeps the health rates of `2026` till the new ones come out.
- So the sums give you a guide, and they do not file your tax.
- Skala lets you file with your spouse, and it lets you claim for kids.
- The flat tax and ryczałt shut both of these out.
- You change the form in `CEIDG`.
- The law gives you till day 20 of the month after the first sale.
- So a January invoice gives you till 20 February.
- The tool shows you this day each year, with the other dues.
- `docs/ryczalt.md` shows how the tool keeps the books on ryczałt.
