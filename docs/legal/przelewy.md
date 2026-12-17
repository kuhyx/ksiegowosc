# This note sets how we pay tax and ZUS

We checked this law on 2026-12-07.
We keep a copy of each source in `data/sources/` (out of git).
We keep the code in `packages/domain/src/payments.ts`.
The command `bun tools/provider-export/src/cli.ts pay` lists the transfers due.

## We pay all tax to one account, the `mikrorachunek`

- We pay PIT, VAT and the PIT-36 sum to the `mikrorachunek podatkowy`.
- Each of us gets our own account.
- The MF builds it from the NIP.
- The page [`podatki.gov.pl/mikrorachunek-podatkowy`](https://podatki.gov.pl/mikrorachunek-podatkowy) shows the parts.
- Its first parts hold the bank code `1010 0071` and then `222`.
- The next digit reads `2` for a NIP, or `1` for a PESEL.
- Next, it holds the ten digits of the NIP.
- We then add the digit `0` at the end, up to `26` digits.
- Two check digits lead the account, as in any IBAN.
- Our code built your account from your NIP on 2026-12-07.
- It got the same account that the provider holds for you.
- The tool checks that the two match, and stops if not.

## The tax transfer has its own fields

- The rule `Dz.U. 2026 poz. 537` sets the fields of the tax transfer.
- That rule took force on 2026-07-21.
- Field 10 holds the kind of tax code: `N` for a NIP.
- Field 11 holds the period, with no marks between the parts.
- For a month it takes the year, `M` and the month.
- So `26M11` means November 2026.
- For a year it takes the year and `R`, so `26R` means 2026.
- Field 12 holds the symbol of the form, or of the tax.
- The symbol must match the list in the rule on tax office accounts.

## Each tax we pay has its own symbol

- We take the list from the rule `Dz.U. 2025 poz. 1305`.
- A new rule keeps these symbols in `2027`: `Dz.U. 2026 poz. 1510`.
- `JPK-V7M` pays the VAT of a month, with the period `26M11`.
- `PIT` pays the PIT advance of a month on skala, with the period `26M11`.
- We send no PIT-5 form now, so the advance takes the bare symbol `PIT`.
- `PIT-36` pays the rest of the tax for the year, with the period `26R`.
- The symbol `PPL` serves the flat tax (`liniowy`), so we do not use it.

## You type the transfer in at your bank

- In your bank, you pick the tax transfer: `przelew podatkowy` or `przelew do US`.
- You then fill in each field from the `pay` list.
- Some banks take all the fields as one title line.
- That line reads `/TI/N<NIP>/OKR/26M11/SFP/PIT/TXT/PIT 26M11`.
- The banks set the form of that line, not the rule.

## We pay ZUS to one account, the NRS

- ZUS gives each payer their own NRS (`numer rachunku składkowego`).
- One transfer pays both social ZUS and the health contribution.
- We can not build the NRS, so we take it from the provider.
- You may set your own in `tax.json` as `zusAccount`.
- The tool checks the IBAN digits of each account first.
- Then it lists the transfer.
- You may write any title, since the NRS tells ZUS who paid.

## We send a DRA each month

- `Art. 47 ust. 2` of the ZUS law covers a payer with no staff.
- Such a payer sends a DRA by day `20` of the next month.
- `Art. 47 ust. 2a` used to free such a payer from it.
- The law struck that point out, so the DRA stays due each month.
- The points `ust. 2d` to `ust. 2f` free some groups, like priests, but not us.
- The DRA guide of ZUS (May 2026) shows the fields: `zus-poradnik-dra.txt`.

## Each tax has a last day

- We pay the PIT advance and ZUS by day `20` of the next month.
- We send the JPK by day `25` of the next month.
- We pay the VAT by the same day.
- We send the PIT-36 by `30` April of the next year.
- We pay its sum by the same day.
- We take the next work day when the last day hits a day off.
- The `pay` list leaves out each sum that the provider marks as paid.
- It also leaves out each sum of `0 zł`.
