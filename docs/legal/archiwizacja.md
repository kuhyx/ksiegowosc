# This note sets how long we keep the books

We checked this law on 2026-12-08.
We keep the tax code (`Ordynacja podatkowa`, OP) in `DU_2026_622`.
We keep the VAT act in `DU_2026_1263` and the PIT act in `DU_2026_592`.
We keep the SUS act in `DU_2026_1474`.
We keep the KKS in `DU_2025_633`.
`docs/backup.md` tells how the tool makes and tests each backup.

## We keep it all for good

- The law sets the least term, and we may keep the books more.
- So the tool keeps each provider copy and each book file for good.
- It keeps the first backup of each month for good too.
- It drops no file when a term below ends.
- The terms below tell you the least that the law wants.
- Each term ends in 10 years at most, so our rule covers all of them.
- You keep the backups for 10 years at the least, and best for good.

## You keep the books till the tax debt ends

- You must keep the books and their proofs that long (`art. 86 § 1 OP`).
- The law ends a tax debt 5 years from the end of a year.
- That year holds the day you had to pay the tax (`art. 70 § 1 OP`).
- The VAT act sets the same term for each VAT log (`art. 112`).
- It sets that term for each invoice too.
- Case: you must pay the PIT for `2026` in April `2027`.
- So you keep the books of `2026` to the end of `2032`.
- Case: you must pay the VAT for November `2026` in December `2026`.
- So the law ends that debt with the year `2031`.
- In short, you keep the books of year `N` to the end of `N+6`.

## Some events stop the clock

- A case of a tax crime stops the count (`art. 70 § 6 pkt 1 OP`).
- A case in a court on a tax act stops it too (`art. 70 § 6 pkt 2 OP`).
- Then you keep the books till that case ends, and more.
- The state can not fine a tax crime past the end of its debt.
- The KKS gives that rule in `art. 44 § 2`.
- The KKS starts that count with the end of the due year.
- It gives that rule in `art. 44 § 3`.

## A loss makes you keep its proofs for more years

- A loss in one year can cut your PIT in the next five years.
- The PIT act gives that rule in `art. 9 ust. 3`.
- The office can check that loss with each year you cut.
- So you keep the proofs of the loss for each such year.
- Case: you cut a loss of `2026` in `2031`.
- Then you keep its proofs to the end of `2037`.
- You have no loss now.

## You keep each invoice so the office can find and read it

- You keep each invoice you send and each you get (`art. 112a ust. 1 VAT`).
- You sort them by the month of the tax.
- You keep each invoice whole, clear and true to its source.
- You keep them in Poland (`art. 112a ust. 2 VAT`).
- You may keep a copy out of Poland in a file on the web.
- The office must reach that file then (`art. 112a ust. 3 VAT`).
- The office may ask to see them at once (`art. 112a ust. 4 VAT`).
- So this PC in Poland holds the one live copy.
- A backup in the cloud holds a locked copy.
- The office reads the main copy, and not that one.

## KSeF keeps its own invoices for ten years

- KSeF keeps each invoice sent to it for 10 years (`art. 112aa ust. 1 VAT`).
- KSeF counts the years from the end of the year of the invoice.
- For those invoices, the law drops the rules of `art. 112` and `art. 112a`.
- The ten years may end first, and the tax debt may last more.
- Then you keep such an invoice out of KSeF too (`art. 112aa ust. 2 VAT`).
- KSeF holds no `BFK` invoice and no PDF from the provider.
- So you must keep those by `art. 112a` on your own.
- The tool keeps the XML of each KSeF invoice in the snapshot too.

## You keep the ZUS forms for 5 years

- You keep a copy of each DRA and each fix of it (`art. 47 ust. 3c SUS`).
- You keep it 5 years from the day you sent it to ZUS.
- You may keep it on a sheet or in a file.
- The law ends a ZUS debt 5 years from its due date (`art. 24 ust. 4 SUS`).
- The act on health care takes that rule (`art. 93 ust. 2`).
- So the law ends a debt for health care the same way.

## You must take your files out of the provider before you stop

- The provider holds your books now: the KPiR, the JPK files and the forms.
- If you stop to pay the provider, you may lose your way in.
- The provider takes the next fee for your plan on `2027-01-10`.
- The law still makes you keep all of it till the end of `2032`.
- So you run one command, and it copies each file from the provider API:

```
bun tools/provider-export/src/cli.ts archive
```

- It only reads; it sends no change to the provider.
- It saves each month of the KPiR in three files: `pdf`, `csv` and `json`.
- It saves the scan of each cost, and the PDF of each sent invoice.
- It skips each draft, since its first PDF would send it out.
- It saves the KSeF XML of each sale and each buy.
- It saves the full data of each JPK, each PIT and each ZUS sum.
- At the end it writes a check sum (`SHA-256`) of each file.
- It puts all of it in `~/.local/share/ksiegowosc/provider-archive/`.
- Each hour, the provider gives you a few reads of the KSeF lists.
- If a step fails, you run the command once more an hour later.

## One step stays by hand, and a tool guides you

- The API gives no JPK XML and no UPO.
- It gives no file of the folder `Dokumenty` too.
- So you run a second command:

```
bun tools/provider-export/src/cli.ts archive-manual
```

- It shows the provider in the browser of the tool.
- You click to save each JPK XML and its UPO.
- You also save each file of the folder `Dokumenty`.
- The tool moves each new saved file to `~/.local/share/ksiegowosc/provider-manual/`.
- It marks a month done when two files name that month.
- It stops after 30 minutes, or when you press `Ctrl+C`.
- The backup takes both folders each night.

## You tell the tax office who keeps your books

- We keep the NIP act in `DU_2025_237`.
- By `art. 5 ust. 4`, your NIP data name the one who keeps your books.
- They also name the place where the books lie.
- You change that data in 7 days from the change (`art. 9 ust. 1`).
- You change it on the CEIDG form (`art. 5 ust. 5a`).
- A late change can bring a fine (`art. 81 § 1 KKS`).
- So when you leave the provider, you send a CEIDG change in 7 days.
- Then the data name you, and this PC as the place.
- The public CEIDG page does not show this data.
- The CEIDG act lists what it shows (`DU_2026_30`, `art. 5`).
- You see your own data when you log in on `https://www.biznes.gov.pl`.
- There you pick your firm and the form to change its data.
- That form shows who keeps your books now.
- The provider set up your firm, so it may have named its own staff.
- Each man can search firms at `https://www.biznes.gov.pl/pl/wyszukiwarka-firm/`.
