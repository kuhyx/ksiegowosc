# This note sets the law for ryczałt

We checked this law on 2026-12-08.
We keep the act on ryczałt in `data/sources/DU_2025_843.txt`.
We keep the health act in `data/sources/DU_2025_1461.txt`.
Each case below gives us a test in `packages/domain/src/ryczalt.test.ts`.

## You pick ryczałt by day 20 of the next month

- You tell the tax office in time (`art. 9 ust. 1`).
- The law gives you till day 20 of the month after the first sale.
- So a January sale gives you till 20 February.
- The tool moves a day off to the next work day.
- You send the pick through `CEIDG`, on `biznes.gov.pl`.
- The pick keeps its hold on the next years, till you change it (`art. 9 ust. 1b`).

## Code work pays `12%` of the sales

- `art. 12 ust. 1 pkt 2b` sets this rate.
- The rate fits code work, like `PKWiU 62.01`.
- Costs do not cut ryczałt.

## You work out a sum for each month

- You work out ryczałt for each month (`art. 21 ust. 1`).
- You pay it by day 20 of the next month.
- You pay the sum for December by 20 January.
- You take off the social ZUS that you paid (`art. 11 ust. 1`).
- You take off half the health part that you paid (`art. 11 ust. 1a`).
- That half counts the health part of a ryczałt firm and no more.
- So you can not take off the skala health part for December 2026.
- A month can leave a sum it can not take off.
- The next month takes that sum.
- We round the base and the tax to whole zł.
- Case: January holds `15,000 zł` and `420.86 zł` of social ZUS.
- So January has a base of `14,579 zł` and a tax of `1,749 zł`.
- Case: February holds `100 zł`, so March takes `582.65 zł` more off.

## The sales of the year set the health part

- The sales from 1 January set the base (`art. 81 ust. 2h`).
- Up to `60,000 zł` of sales, the base takes `60%` of the mean wage.
- Up to `300,000 zł`, the base takes the whole mean wage.
- Past that, the base takes `180%` of the mean wage.
- The health part takes `9%` of that base.
- You set the whole year right in the DRA for April, by 20 May.
- Case: you sell `15,000 zł` a month, so May takes you past the low band.
- So the year owes `4 x 332.23 zł` more in May.

## You send the form for the year

- You send `PIT-28` from 15 February to 30 April (`art. 21 ust. 2 pkt 2`).
- If you send it first, the law dates it 15 February.
- The form sets the whole year: sales less what came off, times `12%`.
- The form counts the sums of each month as paid.
- You pay the rest.
- Case: the three months above give a tax of `3,158 zł` for the year.
- The months paid `3,157 zł`, so you pay `1 zł`.

## You send the list of sales as `JPK_EWP`

- You keep the list of sales in a tool (`art. 15 ust. 12`).
- You send it to the tax office by the day of the form.
- A firm that pays VAT owes this from 2026.
- An act from 2021 sets the start of this rule, in `art. 66`.
- We did not read the text of that act.

## We skip a few odd points

- The law lets new firms pay ryczałt once in three months (`art. 21 ust. 1a`).
- We pay each month, so we skip that.
- The state gives the mean wage for 2027 in January.
- Till then the tool keeps the wage of 2026.
