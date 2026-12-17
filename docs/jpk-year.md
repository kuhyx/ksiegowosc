# The tool makes the JPK of the tax books for each year

- You send a `JPK_V7M` each month.
- So the law asks you for one more file each year.
- On skala, that file holds the KPiR as `JPK_PKPIR` (`art. 24a ust. 1e PIT`).
- On ryczałt, it holds the sales as `JPK_EWP` (`art. 15 ust. 12` of the ryczałt act).
- The first one covers 2026.
- You send it by 30 April 2027, the same day as the `PIT-36` or `PIT-28`.
- The `due` list shows that row.

## How you make it

```
bun tools/provider-export/src/jpk-year-cli.ts 2026           # it makes the file for 2026
bun tools/provider-export/src/jpk-year-cli.ts 2026 korekta   # it makes a fix of the file
```

- The tool reads the last provider snapshot.
- It picks the file by the tax form of that year.
- It checks the file with the MF schema.
- It sets its sums next to the KPiR sums in the provider.
- It saves the file in `~/.local/share/ksiegowosc/jpk-year`.
- It then does a dry run of the send, and sends nothing.

## Who sends the file

- The provider sends this file, as it keeps your books.
- The tool just reads, so it never sends the file.
- So the MF never gets two files.
- The code in the repo calls the test gate, never the live one.
- A test checks each source file for the live host.
- In place of a send, the tool does a dry run.
- It builds all that the gate would get: the `InitUpload` and the `AuthData`.
- It builds the locked ZIP too.
- It locks them with the MF live key, which works up to `2027-07-07`.
- It then reads the ZIP back to check that it holds the same file.
- It checks that the `InitUpload` names the file, its size and its `SHA-256`.
- It sets the sums of each month next to the provider `KPiR`.
- It names each month where the two sums part.
- It saves it all in a `.sim` folder next to the file.
- It sends nothing.
- The gate checks you by the `przychód` sum on an old PIT.
- A send takes the PIT from two years before the year you send it.
- So a send in 2027 needs your PIT for 2025, and a send in 2028 needs 2026.
- The tool reads that sum from `pitIncome` in `~/.config/ksiegowosc/tax.json`.
- With no sum, the dry run tells you which year to get.

## One command gets the sum

```
ksiegowosc pit-income            # it finds the year your next send needs
ksiegowosc pit-income 2025 none  # you sent no PIT for 2025: it saves "0"
```

- The tool reads your PIT from `~/Downloads`, as XML or PDF.
- If it finds none, it starts the `e-Urząd Skarbowy` site for you.
- You log in and get the PIT for that year.
- For a PIT you fixed later, you get the fix.
- The tool sees the new file in seconds and saves the sum in `tax.json`.
- It takes your own sum: box 85 on the `PIT-37`, box 135 on the `PIT-36`.
- On a joint PIT your PESEL tells it your half: box 122 or 197.
- If the law made all your pay tax-free, it takes box 50 or 51.
- It never adds your sum to your spouse's.
- You may send a `PIT-37` and a `PIT-38` for one year.
- Then the gate takes the sum from one of the two.
- The MF says: never add the sums of two forms.
- The tool takes the `PIT-37` or `PIT-36` and skips the rest.
- The tool takes a fixed PIT first, then the last file you got.
- The MF schemas on `crd.gov.pl` set each box.
- For a form it does not know, it asks you to type the sum.

- We never sent a real file in a test.

## Where the tool gets each address

- Each line of the KPiR needs the address of the client or the seller.
- For a sale, the tool takes the address from the invoice.
- For a cost, it asks the MF white list by the seller's NIP.
- For an EU firm, it asks `VIES`, the EU list of VAT firms.
- For Anthropic Ireland, `VIES` gives `South Bank House, Barrow Street, D04TR29`.
- The provider KPiR has a `D04 E5W5` address for that firm.
- The Anthropic invoice has no such address at all.
- So the tool takes the `VIES` one.
- If a firm is on no list, you write its address in `~/.config/ksiegowosc/addresses.json`.
- Each line of that file names the firm, then gives its address.
- The tool takes the NIP or the name of the firm.
- The tool stops and names each cost that has no address.

## The tool keeps each schema out of git

- The MF put both schemas on one page of `gov.pl`.
- You find that page at `gov.pl/web/kas/struktury-jpk-w-podatkach-dochodowych`.
- `JPK_PKPIR (3)` has the name space `http://jpk.mf.gov.pl/wzor/2024/10/30/10302/`.
- `JPK_EWP (4)` has the name space `http://jpk.mf.gov.pl/wzor/2024/10/30/10301/`.
- `packages/xml/src/xsd.ts` gets each file on first use.
- It checks each file by the sum in `packages/xml/schema/jpk_pkpir3` or `jpk_ewp4`.

## The tool's sums match the provider's

- On `2026-12-08` we ran it on the real books for 2026, up to November.
- The file passed the schema.
- Its sales and costs matched the provider KPiR to the grosz.
