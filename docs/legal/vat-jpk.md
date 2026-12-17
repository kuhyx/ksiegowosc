# This note sets the law for VAT and the JPK

We checked this law on 2026-12-07.
Each rule names its source in the VAT act or in the tax code.
Each case below gives us a test in the code.

## The month of the work holds each sale

- The month when we end the work holds the sale (`art. 19a ust. 1`).
- If we bill each month, the last day of the month sets it (`art. 19a ust. 3`).
- If the client pays first, we use the month of pay (`art. 19a ust. 8`).
- Case: `1/11/2026` sells work done on `2026-11-30`.
- So the JPK of November holds it.
- Case: `1/07/2026` sells work done on `2026-06-30`.
- So the JPK of June holds it, though the invoice bears a July date.

## A sale to our US client adds no VAT

- Our client has its seat out of the EU.
- So `art. 28b` puts the sale out of Poland.
- The JPK lists the net sum in field `K_11`.
- Field `K_12` takes only work sold to a firm in the EU (`art. 100 ust. 1 pkt 4`).
- So we leave `K_12` at `0` for our US client.
- Case: one sale of `10,000 zł` gives `K_11 = 10000.00`.
- The main part of the JPK drops the grosze and shows `P_11 = 10000`.
- That part rounds each sum to whole zł (`art. 63 § 1` of the tax code).

## Each row of the JPK shows its KSeF state

- Since `2026-02-01`, each invoice row in the JPK needs one of four marks.
- `NrKSeF` gives the KSeF code that the invoice has when we send the JPK.
- `BFK` marks an invoice made out of KSeF, like a `PDF` sent by mail.
- `OFF` marks an invoice made while KSeF was down, as the MF said.
- `DI` marks a proof that is not an invoice.
- Case: we sent the June JPK by `2026-07-27`.
- KSeF gave `1/07/2026` its code on `2026-07-28`, too late for that JPK.
- So that row had to bear `BFK`.
- A `BFK` row needs no fix later.

## We may take back the VAT we pay on costs

- We sell only work out of Poland, and that work bears no VAT here.
- Still, `art. 86 ust. 8 pkt 1` lets us take back VAT on costs for that work.
- The cost must give that right if we made the same sale in Poland.
- We must keep proof that links the cost to the sale.
- We take the VAT back in the month we get the invoice (`art. 86 ust. 10`).
- We may also do it in one of the next three months (`art. 86 ust. 11`).
- After that, a fix of the old JPK can claim it (`art. 86 ust. 13`).
- That right lasts five years.
- Case: the provider fee costs `250.00 zł` net and `57.50 zł` of VAT.
- The JPK gets `K_42 = 250.00` and `K_43 = 57.50`.

## An import from the EU makes us pay its VAT

- A firm in the EU sold us a service.
- Its invoice shows no VAT.
- `art. 28b` puts that service in Poland.
- So we owe its VAT (`art. 17 ust. 1 pkt 4`).
- In the same JPK we take that VAT back as a cost.
- So we pay no more tax in the end.
- We need a VAT code for trade in the EU first (`art. 97 ust. 3`).
- We put the import in the month when the work ends.
- If we pay first, we use the month when we pay.
- We turn a sum in euro into zł at the NBP rate (`art. 31a ust. 1`).
- We take the rate of the last work day before the tax point.
- Since `2021-10-01`, no three month term cuts the right to take it back.
- Case: on `2026-08-10` a firm in Ireland sent us the bill `OCI615G4-3336`.
- It bills `100.00` euro.
- The NBP rate of `2026-08-07` gives `4.3010`.
- So the net sum makes `430.10 zł`, and VAT at `23%` makes `98.92 zł`.
- The JPK of August gets `K_29 = 430.10` and `K_30 = 98.92`.
- It also gets the same sums back in `K_42` and `K_43`.
- We treat a service from a firm out of the EU the same way.
- Fields `K_27` and `K_28` take a rare import out of the scope of `art. 28b`.

## We can keep or get back the VAT that the state owes us

- Each month our VAT on costs tops our VAT on sales.
- The firm may move that sum to the next month (`art. 87 ust. 1`).
- It may also ask the state to pay it back to the bank.
- We sell only work out of Poland.
- So `art. 87 ust. 5` sends us to the term in `art. 87 ust. 2`.
- Since `2026-02-01` that term gives the state `40` days to pay it back.
- We pick that term with field `P_560` in the JPK.
- The JPK puts the sum we ask back in `P_54`.
- It puts the sum we move on in `P_62`.

## We send the JPK and pay the tax by day `25`

- We send the JPK for each month by day `25` of the next month.
- We pay any tax due by that day too (`art. 99 ust. 1`, `art. 103 ust. 1`).
- We take the next work day when the term hits a day off.
- The tax code gives that rule in `art. 12 § 5`.
- Case: the JPK for November has a due date of `2026-12-28`.
- We get no work day from `25` to `27` in that month.

## A `GTU` mark shows each kind of sale with a high risk

- A `GTU` mark shows a kind of good or service with a high risk.
- Our work writes code, and no `GTU` mark fits that.
- We would need `GTU_12` if we sold tips to firms or taught them.
- Our client has no link to us, so we set no `TP` mark.

## We fix a wrong JPK with a new one

- A new JPK with the fix takes the place of the old one.
- The tax code gives that rule in `art. 81`.
- If the fix makes us owe more tax, we pay it with interest.
- We pay on the same day that we send the fix.
- A note to the tax office can spare us a fine.
- The code of tax crimes gives that rule in `art. 16`.
- We send that note before the office finds the flaw.

## We still ask these points

- Did the JPK of June give `1/07/2026` the `BFK` mark?
- The provider does not show the JPK rows through the API.
- So we must check it in the provider app.
- Did the JPK of August hold the import from Ireland?
- Does the firm hold a VAT code for trade in the EU?
- The bill from Ireland shows no VAT, so that firm saw such a code.
- Did the firm move each sum to the next month?
- Or did it ask the state to pay it back?
