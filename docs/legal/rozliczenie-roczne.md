# This note sets the law for the PIT-36 of the whole year

We checked this law on 2026-12-08.
We keep the PIT act in `data/sources/DU_2026_592` (out of git).
The note `pit-skala.md` shows how we work out the tax of the year.
This note adds the dates, the joint form and the cuts.
We keep the code in `packages/domain/src/pit36.ts` and `pit.ts`.

## We send the PIT-36 from 15 February to 30 April

- The PIT act sets the dates in `art. 45 ust. 1`.
- For `2026` we send it from `2027-02-15` to `2027-04-30`.
- The law counts a form sent first as sent on 15 February.
- We pay the rest of the tax by the same day (`art. 45 ust. 4`).
- The `PIT/B` sheet holds the gain of the firm.
- The `PIT/O` sheet holds the cuts from the gain and the tax.
- The provider's tax man sends the PIT-36 for `2026`.
- We work out the same form, and the gate checks that both match.

## You may join the tax with your spouse

- The PIT act sets the joint form in `art. 6 ust. 2`.
- The law asks you to keep the marriage for the whole year.
- The law counts a new marriage from its first day.
- You must share your goods in law (`wspólność majątkowa`) all that time.
- You tick the joint form in the PIT-36.
- One of you may tick it for both of you (`ust. 2a`).
- Each of you first takes off your own cuts from your gain.
- Then we add both gains and split the sum in two.
- Skala takes its tax from that half, and we pay twice that tax.
- The law lets you use it when your spouse had no gain (`ust. 3`).
- One of you may pay a flat `19%` or `ryczałt`.
- Then the law bars the joint form (`ust. 8`).
- The code `jointSkalaTax` works it out.

## You send the PIT-36 on your own

- You told us that you have no spouse and no kids.
- So the law bars the joint form for you.
- The law gives you no cut for a child.
- On your own, skala takes `4,567 zł` of our guess for `2026`.

## An IKZE can cut your tax for `2026`

- You keep money for your old age in an `IKZE`.
- A bank or a fund runs the account for you.
- You may cut your gain by what you paid in that year (`art. 26 ust. 1 pkt 2b`).
- You claim the cut in the PIT-36.
- If you run a firm, the law lets you put in `16,956 zł` in `2026`.
- The state sets that cap at `1.8` times the mean pay (`9,420 zł`).
- The rest of us get `11,304 zł`, or `1.2` times that pay.
- Each year, the state sets a new cap.
- Our library lacks that act, so we took the cap from the web.
- The money must reach the account by `2026-12-31`.
- So you send it a few days before that day.
- You lose the part of the cap that you do not use in `2026`.
- The full cap cuts your tax for `2026` from `4,567 zł` to `2,532 zł`.
- So the tax office would give you back about `2,035 zł` more.
- The cut does not change your ZUS for health.
- You may take the money out after you turn `65`.
- Then you pay a flat `10%` of what you take out (`art. 30 ust. 1 pkt 14`).
- If you take it out before `65`, skala counts it as gain (`art. 20 ust. 1`).
- So you put in only the money you can leave there for years.
- You write what you paid in `~/.config/ksiegowosc/tax.json`, as `"ikze": {"2026": "16956.00"}`.
- Then `cli.ts pit36` takes it off the base.
- With no sum there, it shows what the full cap would save.
- A `"0"` there means you chose no `IKZE`, so it shows no such hint.

## The PIT act gives these cuts from the gain

- You may cut the gain by what you paid to an `IKZE` (see above).
- You may cut the gain by the web bill, `760 zł` at most (`art. 26 ust. 1 pkt 6a`).
- You get the web cut in two years in a row (`ust. 6h`).
- After that, you lose it for good.
- You may cut gifts to an `OPP` and like groups (`art. 26 ust. 1 pkt 9`).
- The gifts may cut `6%` of the gain at most (`ust. 5`).
- You need a bank proof of each gift of cash (`ust. 7`).
- A cost that the firm took may not cut the gain twice (`ust. 13a`).
- So the web bill of the firm gives no web cut.
- You may own a house.
- Then the cost of work that saves heat may cut the gain (`art. 26h`).
- That cut gives `53,000 zł` at most.

## The PIT act gives a cut from the tax for each child

- `art. 27f` gives the cut for each child in the age of `0` to `17`.
- For one child it gives `92.67 zł` a month.
- With one child, you and your spouse may earn `112,000 zł` at most.
- With no spouse, you may earn `56,000 zł` at most for one child.
- For two kids, each gets `92.67 zł`, with no cap on the gain.
- The third child gets `166.67 zł`, and each next child gets `225 zł`.

## You may give `1.5%` of the tax to a good cause

- You pick one group (`OPP`) from the state list (`art. 45c`).
- The tax office sends it up to `1.5%` of your tax.
- You must send the form on time, and pay all the tax.
- A late fix keeps that right for one month past the last day.

## You told us these facts

- You have no spouse, and you share no goods with a spouse.
- You have no kids.
- You gave no gifts in `2026`.
- You chose no `IKZE` for `2026` (`"ikze": {"2026": "0"}`).
