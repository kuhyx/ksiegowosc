# The tool counts the flat 19% tax

- The law calls the flat `19%` tax `podatek liniowy` (`art. 30c PIT`).
- The provider shows your form, or you set it in `tax.json`:

```
"form": { "2027": "liniowy" }
```

- The tool counts `19%` for each year with that form.
- `cli.ts forms 2027` sets the three forms side by side.

## You pay a tax sum each month

- Each month the tool adds the gain from 1 January.
- It takes off the social ZUS you paid this year.
- It takes off the health ZUS you paid this year, up to a cap.
- The state sets the cap each year (`art. 30c ust. 2c`).
- 2026 has a cap of `14,100 zł`, and 2027 has `15,100 zł`.
- `M.P. 2026 poz. 1163` sets the 2027 sum. The tool keeps a copy in `data/sources/`.
- The tool keeps the caps in `HEALTH_CAP_19` (`packages/domain/src/forms.ts`).
- For a later year the tool takes the last known cap.
- Each November we add the new year's cap to that list.

## The tool finds the new cap

```
ksiegowosc health-cap   # it checks the cap of this year and the next
```

- The state puts each new cap in `Monitor Polski`, most years in November.
- The tool finds it on `api.sejm.gov.pl`.
- It reads the sum from the PDF of that act.
- From 1 October, the `remind` timer looks up next year's cap.
- It makes one call in 3 days at most.
- Once the list has the cap, it stops the calls.
- A new cap puts a `NEW` line in your note.
- That line holds the code line to add.
- The tool may hold a cap that the PDF does not match.
- Then you get a `WARN` line.
- A new year with no cap out gives a `WARN` line too.
- Then the tool takes the last cap it knows.
- The search site can block a run of calls.
- The tool then shows "can't check now" and tries the next day.
- `tools/provider-export/src/health-cap.test.ts` reads the real `M.P. 2026 poz. 1163`.
- The tool skips the health ZUS for a month on skala or ryczałt.
- The tool takes `19%` of the rest, in whole zł.
- It takes off the sums of the past months.
- You pay the rest by day 20 of the next month.
- The `due` list shows each sum as `PIT-5L`.
- The transfer to the `mikrorachunek` takes the symbol `PPL`.
- `19%` gives no cut and no tax-free sum.

## Health ZUS takes 4.9% of the gain

- Health ZUS takes `4.9%` of last month's gain, less social ZUS.
- It takes at least `9%` of the least wage, like skala.
- The DRA puts the gain, base and sum in `XI`, from `p5` to `p8`.
- If the floor wins, the DRA takes the least wage as the base.
- In the first January on `19%`, health ZUS takes the floor (see `docs/dra-kedu.md`).
- The April DRA sets the year right in block `XII`, `p13` to `p20`.

## You send the `PIT-36L` by 30 April

```sh
bun tools/provider-export/src/cli.ts pit36l 2027   # it works out the `PIT-36L`
```

- The tool takes the closed months as they are.
- It takes each month to come as a copy of the last closed one.
- It shows the tax for the year, the sums you paid, and the rest.
- The `due` list shows `PIT-36L` on 30 April.
- You send the KPiR as `JPK_PKPIR` by the same day (`docs/jpk-year.md`).
- The `pit36` command shows an error for a year on `19%`.

## The tests check each sum by hand

- `packages/domain/src/liniowy.test.ts` checks the tax and the cap.
- Case: January brings `20,000 zł` and `1,000 zł` of costs.
- In January you pay `3,610 zł`: `19%` of `19,000 zł`.
- February brings `20,000 zł` more, and you paid `931 zł` of health.
- So in February you pay `3,433 zł` more.
- `tools/provider-export/src/due.test.ts` checks the `PIT-5L` and `PIT-36L` rows.
- `packages/xml/src/kedu-dra-liniowy.test.ts` checks block `XI` with the ZUS schema.
