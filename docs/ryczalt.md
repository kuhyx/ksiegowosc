# The tool keeps the books on ryczałt

`docs/legal/ryczalt.md` holds the law and the tests for it.
This page shows how you turn it on and use it.

## The tool reads the form from the provider

- The provider keeps a list of forms, each with a start day.
- That list shows the form your firm runs for real.
- The tool reads it from each snapshot.
- A form keeps its hold on the next years till you change it (`art. 9 ust. 1b`).
- The API of `CEIDG` does not give the form.
- So the tool can not read the form there.
- Once you leave the provider, you set the form in `~/.config/ksiegowosc/tax.json`.
- You write `"form": { "2027": "ryczalt12" }` from the proof that `CEIDG` sends you.
- If tax.json and the provider show two forms, the note of the day warns you.
- The row for 20 February shows the form that the provider runs for next year.
- `cli.ts forms 2027` shows you which form costs less.
- Tell mBank too: its terms for firm accounts ask it (chapter 15, point 1 g).
- We read those terms of 5 November 2026 on 13 December 2026.
- We keep them in `data/sources/mbank-regulamin-rachunkow-dla-firm-2026-11-05.txt`.
- You change the data in the mBank web site: `Pomoc`, `Załatw swoje sprawy`, `Zmień dane`.
- The books are then `Ryczałt ewidencjonowany`, not `Książka przychodów i rozchodów`.
- No such field? Write in the chat, or call mLinia for firms: `783 300 800`.
- The last three pages of the ryczałt guide in the app show it.
- The third gives the note for the chat, to copy.
- When the provider shows ryczałt, the step `Forma opodatkowania` is done.
- It keeps those three pages under `Krok po kroku`.
- The tool counts the flat `19%` too, as `docs/liniowy.md` shows.

## The list of dues shows the ryczałt rows

```sh
bun tools/provider-export/src/cli.ts due      # it lists ryczałt for each month, where skala lists PIT-5
bun tools/provider-export/src/cli.ts pit28    # it works out the form for this year
bun tools/provider-export/src/cli.ts pit28 2027
```

- Each row shows the month, the base, and the sum you pay.
- The ZUS row takes the health part by the sales of the year.
- The row for May asks you to set the health part right.
- The `PIT-28` row takes the place of the `PIT-36` row.
- That row asks you for the list of sales as `JPK_EWP` too.
- `pay` gives you the tax fields for each transfer.
- A month of ryczałt takes the form `PPE`.
- The rest for the year takes the form `PIT-28`.
- `bank` links each paid sum to its row by that form.

## `dra` makes the DRA for a month of ryczałt

- On ryczałt, the DRA shows the sales of the year so far (block `XI`).
- That takes the place of the gain.
- The DRA shows the health base of that sales band too.
- The April DRA sets the health part of last year right (block `XII`).
- For each month, it takes the band of the year's sales.
- It sets that next to the health sums you paid each month.
- If you owe more, the tool adds that to the April health sum.
- The ZUS guide to the DRA tells us to do that.
- If ZUS owes you, the DRA only shows the sum.
- You ask ZUS for it with the form `RZS-R` in eZUS.
- Both kinds of DRA pass the ZUS schema in the tests.

## `pit28` fills the months that have not closed

- It takes the closed months from the books.
- It fills each month to come with the sales of the last closed month.
- It shows the sum for each month and for the year.
- It shows the rest you pay or get back.
- The tool rounds the sum of each month to whole zł.
- So the year may ask a few zł more or less.

## You make the switch in four steps

1. You change the form in `CEIDG`, on `biznes.gov.pl`.
2. You do it from 1 January to 20 February 2027, and a day off moves that day to 22 February.
3. You tell the provider staff that 2027 runs on ryczałt.
4. You set the `12%` rate on the "IT Services" line in the provider.

- The app lists these steps in `Koniec roku` (`docs/year-end.md`).
- You can not do step 1 in December.
- The day of the change is 1 January, and `CEIDG` takes no day from the future.
- From 1 January the note of the day reminds you (`ryczaltNote` in `tools/provider-export/src/remind.ts`).
- It stops once tax.json or the provider shows ryczałt for the year, or the day has passed.
- The provider keeps a list of forms with a start day for each.
- So the provider can run skala for 2026 and ryczałt for 2027.
- Our provider key can only read, so the tool can not change it.
- `https://help.provider.example/articles/360011564119` shows the provider side.
- The next snapshot then shows ryczałt, and the tool goes with it.

## Skala needs large costs to win

- We took `180,000 zł` of sales for 2027.
- Skala then needs costs of `33,469 zł` or more to beat ryczałt.
- The flat tax then needs costs of `42,686 zł` or more to beat ryczałt.
- Our made-up firm paid `1,940 zł` of costs in six months.
- On skala, each zł of cost saves you about `0.41 zł`.
- So a cost that you buy for the tax cut costs you more.
