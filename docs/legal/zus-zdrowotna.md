# This note sets the law for ZUS and the health contribution

We checked this law on 2026-12-03.
A ZUS sheet, `Masz wybór`, gives the main rules.
We keep a copy in `data/sources/` (out of git).
Each case below gives us a test in the code.

## The example firm

- Example: a firm starts on `2026-02-02` and sells `10,000 zł` a month.
- Its client is Example Client Ltd.
- The cases leave costs out.

## After the `ulga na start` comes preferential ZUS

- The `ulga na start` frees a new firm from social ZUS for `6` months.
- A firm that starts on the 1st of a month counts that month.
- A firm that starts on a later day counts from the next month.
- Case: the example counts from March, so it ends after `2026-08-31`.
- From `2026-09-01` it pays social ZUS at the preferential rate.
- It must tell ZUS in `7` days, so by `2026-09-08`.
- A ZWUA form ends code `05 40` from `2026-09-01`, with cause `600`.
- A ZUA form starts code `05 70` from the same day.
- The end of each code shows your state of pension and health.
- On the ZUA you also choose if you want sickness cover.
- A late form does not cut what you owe.
- If you miss the term, you fix the forms and pay with interest.
- A late form may start sickness cover later than you want.

## We fill the two forms like this

The command `bun tools/provider-export/src/cli.ts zus-forms` prints each field.
Four ZUS guides give the rules, and `data/sources/` keeps them.
The guide for firms (2026, case 94) sets the two steps.
The ZWUA guide and the ZUA guide set the fields.
The guide `Ogólne zasady` lists the codes.

- The ZWUA ends the code `05 40 0 0` on `2026-09-01`.
- The ZWUA date marks the first day off the old code.
- The ZWUA takes the cause `600`, `inna przyczyna wyrejestrowania`.
- Block `V` of the ZWUA serves a lost job, so it stays blank here.
- The ZUA starts the code `05 70 0 0` on the same day.
- So the cover has no gap.
- The last digits `0 0` mean no pension and no health ruling.
- The ZUA marks the old age, pension and harm cover with `X`.
- The law makes those three a must for a firm.
- If you pick sickness cover, you mark it in block `VIII`.
- The ZUA gives the health cover the same day.
- It names the `NFZ` branch of the place where you live, such as `01R`.

## A second job can change all of this

- A job may pay you at least the least wage.
- Then that job brings its own social ZUS.
- So the firm owes no social ZUS, just the health contribution.
- In that case we send a ZZA form, not a ZUA, with code `05 70`.
- We still count the months of preferential ZUS from the same day.

## We pay preferential ZUS for `24` months

- The preferential base must reach at least `30%` of the least wage.
- The law sets the least wage for `2026` at `4,806 zł`.
- So the base takes `1,441.80 zł` in `2026`.
- We pay old age at `19.52%`, so `281.44 zł`.
- We pay the pension for those who can not work at `8%`, so `115.34 zł`.
- We pay cover for harm at work at `1.67%`, so `24.08 zł`.
- Sickness cover at `2.45%` adds `35.32 zł`, if you pick it.
- That makes `420.86 zł` in all, or `456.18 zł` with sickness cover.
- The least wage for `2027` makes `4,950 zł`, so the base takes `1,485.00 zł`.
- Then the same rates give `433.47 zł`, or `469.85 zł` with sickness cover.
- We round each part to the grosz on its own.
- A firm on preferential ZUS pays no `Fundusz Pracy`.
- Case: the example pays it from `2026-09-01` to `2028-08-31`.

## After that, we may use `Mały ZUS Plus`

- `Mały ZUS Plus` takes a base from the gain of the year before.
- A firm may use it if its sales of the year before stay low.
- The law sets that cap at `120,000 zł` of sales.
- Case: the example sold `110,000 zł` in `2026`, so it may pass that test.
- A firm may use it for `36` months in any `60`.
- We must check this rule again in `2028`.

## The health contribution on skala takes `9%` of the gain

- On skala the firm pays `9%` of its gain from the month before.
- The gain means sales less costs.
- We also take off the social ZUS we do not count as a cost.
- In the first month we have no gain from the month before.
- So we pay `9%` of the least wage for that month.
- The floor takes the least wage from the first day of the ZUS year.
- ZUS starts that year in February and ends it in January.
- Case: February `2026` had no month before, so the firm paid `432.54 zł`.
- That sum makes `9%` of `4,806 zł`, the least wage of `2026`.
- Case: for March it took the gain of February, `10,000 zł`, and paid `900.00 zł`.
- Case: each month to October it paid `900.00 zł` the same way.
- Case: it paid the first social ZUS, `420.86 zł`, in October.
- So for November it took `9,579.14 zł`, and paid `862.12 zł`.
- Case: for December and January it paid `862.12 zł` too.
- On skala the health contribution does not cut the PIT.
- From February `2027` ZUS sets the floor at `445.50 zł`.

## We square the health contribution once a year

- The DRA for April holds the sum for the year.
- We send it by `2027-05-20`.
- The sum for the year takes `9%` of the gain of all of `2026`.
- For the floor, ZUS counts each month we ran the firm.
- It then takes each month times the least wage.
- Case: the firm pays ZUS for `12` months: February `2026` to January `2027`.
- Those months hold the gain of just `11` months.
- So the sum for the year should give back about the first month.
- Case: the firm makes `110,000 zł` in `2026`.
- It paid `1,262.58 zł` of social ZUS that year, so the gain makes `108,737.42 zł`.
- And `9%` of it gives `9,786.37 zł`.
- It paid `10,218.90 zł` for February to January.
- So ZUS owes it `432.53 zł`.

## We send the DRA and pay ZUS by day `20`

- We pay ZUS for each month by day `20` of the next month.
- We take the next work day when the term hits a day off.
- Case: we pay ZUS for January `2027` by `2027-02-22`.
- We get no work day on `2027-02-20` or `2027-02-21`.
- We get a new health contribution each month.
- So we send a DRA each month too.
- We take this rule from `Art. 47 ust. 2` of the ZUS law (see `przelewy.md`).

## You check that the change went through

- The forms can go out by your own hand or by the accountant's.
- By the last day of the term, you check in `eZUS` that both forms went out.
- No code can ask ZUS, since `eZUS` has no API for us.
- So `due` checks the provider data once the term ends.
- The provider must show the preferential sum of social ZUS for the first month.
- The provider must drop the `ulga na start` too.
- If one of these fails, `due` warns you to check `eZUS`.
- You still check `eZUS` once, since the provider may show old data.

## We still ask these points

- Does ZUS give back what it owes on its own?
- Or does the firm need to ask ZUS for it?
