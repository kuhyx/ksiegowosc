# This note sets the law for ZUS and the health contribution

We checked this law on 2026-12-07.
A ZUS sheet, `Masz wybór`, gives the main rules.
We keep a copy in `data/sources/` (out of git).
Each case below gives us a test in the code.

## We must act now: we start preferential ZUS on `2027-01-01`

- We set up the firm on `2026-06-08`, in the course of a month.
- So ZUS counts the six months of the `ulga na start` from July.
- We lose the `ulga na start` after `2026-12-31`.
- From `2027-01-01` the firm pays social ZUS at the preferential rate.
- We must tell ZUS in `7` days, so by `2027-01-08`.
- A ZWUA form ends code `05 40` from `2027-01-01`, with cause `600`.
- A ZUA form starts code `05 70` from the same day.
- The end of each code shows your state of pension and health.
- On the ZUA we also choose if we want sickness cover.
- A late form does not cut what we owe.
- If we miss the term, we fix the forms and pay with interest.
- A late form may start sickness cover later than we want.

## We fill the two forms like this

The command `bun tools/provider-export/src/cli.ts zus-forms` prints each field.
Four ZUS guides give the rules, and `data/sources/` keeps them.
The guide for firms (2026, case 94) sets the two steps.
The ZWUA guide and the ZUA guide set the fields.
The guide `Ogólne zasady` lists the codes.

- The ZWUA ends the code `05 40 0 0` on `2027-01-01`.
- The ZWUA date marks the first day off the old code.
- The ZWUA takes the cause `600`, `inna przyczyna wyrejestrowania`.
- We leave block `V` of the ZWUA blank, since we lost no job.
- The ZUA starts the code `05 70 0 0` on the same day.
- So the cover has no gap.
- The last digits `0 0` mean we get no pension and have no health ruling.
- The ZUA marks the old age, pension and harm cover with `X`.
- The law makes those three a must for a firm.
- If we pick sickness cover, we mark it in block `VIII`.
- The ZUA gives the health cover the same day.
- It names the branch `07R` (`Mazowiecki`) of the `NFZ`, for `Warszawa`.

## A second job can change all of this

- A job may pay you at least the least wage.
- Then that job brings its own social ZUS.
- So the firm owes no social ZUS, just the health contribution.
- In that case we send a ZZA form, not a ZUA, with code `05 70`.
- We still count the months of preferential ZUS from `2027-01-01`.

## We pay preferential ZUS for `24` months

- The preferential base must reach at least `30%` of the least wage.
- The law sets the least wage for `2027` at `4,950 zł`.
- So we take a base of `1,485.00 zł`.
- We pay old age at `19.52%`, so `289.87 zł`.
- We pay the pension for those who can not work at `8%`, so `118.80 zł`.
- We pay cover for harm at work at `1.67%`, so `24.80 zł`.
- Sickness cover at `2.45%` adds `36.38 zł`, if we pick it.
- We pay `433.47 zł` in all, or `469.85 zł` with sickness cover.
- We round each part to the grosz on its own.
- A firm on preferential ZUS pays no `Fundusz Pracy`.
- We pay it from `2027-01-01` to `2028-12-31`.

## After that, we may use `Mały ZUS Plus`

- `Mały ZUS Plus` takes a base from the gain of the year before.
- A firm may use it if its sales of the year before stay low.
- The law sets that cap at `120,000 zł` of sales.
- We sell about `110,880 zł` a year, so we may pass that test.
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
- Case: June `2026` had no month before, so we paid `432.54 zł`.
- We got that sum as `9%` of `4,806 zł`, the least wage of `2026`.
- Case: for July we took the gain of June, `10,000 zł`, and paid `900.00 zł`.
- Case: for August we took `9,740.00 zł`, and paid `876.60 zł`.
- Case: for September we took `9,319.90 zł`, and paid `838.79 zł`.
- Case: for October and November we took `9,750.00 zł`, and paid `877.50 zł`.
- On skala the health contribution does not cut our PIT.
- From February `2027` ZUS sets the floor at `445.50 zł`.

## We square the health contribution once a year

- The DRA for April holds the sum for the year.
- We send it by `2027-05-20`.
- The sum for the year takes `9%` of the gain of all of `2026`.
- For the floor, ZUS counts each month we ran the firm.
- It then takes each month times the least wage.
- We pay ZUS for eight months: June `2026` to January `2027`.
- Those months hold the gain of just `7` months.
- So the sum for the year should give back the first month.
- Case: say December brings the same gain as November.
- Then the firm makes a gain of `68,059.90 zł` in `2026`.
- And `9%` of it gives `6,125.39 zł`.
- We pay `6,557.93 zł` for June to January.
- So ZUS owes us `432.54 zł`, the sum of June.

## We send the DRA and pay ZUS by day `20`

- We pay ZUS for each month by day `20` of the next month.
- We take the next work day when the term hits a day off.
- Case: we pay ZUS for January `2027` by `2027-02-22`.
- We get no work day on `2027-02-20` or `2027-02-21`.
- We get a new health contribution each month.
- So we send a DRA each month too.
- We take this rule from `Art. 47 ust. 2` of the ZUS law (see `przelewy.md`).

## You told us these facts

- You have no job, just the firm, so we send a ZUA form.
- The `umowa zlecenie` ran from January to May, so it does not change ZUS.
- You chose no sickness cover, so we pay `433.47 zł` a month.
- You get no pension and have no health ruling (2026-12-07).
- So both codes take `0 0` as their last two digits.
- The provider staff will send the ZWUA and the ZUA for you.
- By `2027-01-08` you check in `eZUS` that both forms went out.
- No code can ask ZUS, since `eZUS` has no API for us.
- So `due` checks the provider data from `2027-01-09` on.
- The provider must show `433.47 zł` of social ZUS for `2027-01`.
- The provider must drop the `ulga na start` too.
- If one of these fails, `due` warns you to check `eZUS`.
- You still check `eZUS` once, since the provider may show old data.

## We still ask these points

- The provider data still shows the `ulga na start`, with no end date.
- Does ZUS give back what it owes us on its own?
- Or do we need to ask ZUS for it?
