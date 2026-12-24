# A dry run checks our tax code

```sh
ksiegowosc simulate
```

- It runs our tax code on sums whose right end we know.
- It prints `ok` or `DIFF` for each check, and ends with the count.
- A `DIFF` gives the exit code 1.
- It reads no provider data, and it sends nothing.
- `simulate.test.ts` runs it in `bun test` too.

## First, it runs the sums that the law and ZUS print

- The ZUS DRA guide for 2026 gives the parts of the low social ZUS.
- It sets the base at 1441,80 zł, and the pension part at 281,44 zł.
- It gives the least health sum, 432,54 zł, through January 2027.
- It gives 19% health: 4,9% of 15 000 zł makes 735 zł.
- It gives the three ryczałt health sums: 498,35, 830,58 and 1495,04 zł.
- The ZUS guide for firms gives case 71: a year of 19% health.
- The PIT act gives the skala tax at 30 000, 120 000 and 150 000 zł.
- `M.P. 2026 poz. 1163` gives the 19% health cap for 2027: 15 100 zł.
- We keep the guides in `data/sources`.

## Then, it runs a firm we made up, for 2027

- We start our firm on 2 February 2026.
- It bills 10 000 zł a month to a client in the UK.
- It pays 100 zł a month, plus VAT, to an accountant.
- The tool tries skala on the whole year 2027.
- Then it tries 19% and ryczałt on that same year.
- For each form, it runs the real DRA of each month.
- It also runs the PIT dry run and the JPK of the year.
- `simulate.ts` holds a twin of the tax rules, made on its own.
- The twin takes no tax code of ours, just the rules of the law.
- Each sum of our code must match the sum of the twin.

## We checked the twin by hand

- Low social ZUS in 2027 takes 30% of 4950 zł as its base: 1485 zł.
- The three parts on that base make 433,47 zł a month.
- On skala, we get a tax base of 113 611 zł.
- We owe a tax of 10 033 zł on it.
- The PIT-5 sums reach 13 633 zł, so the office gives back 3600 zł.
- The gap makes the 3600 zł cut: the PIT-5 sums skip it, as the provider does.
- On 19%, we paid 5568,18 zł of health in 2027, below the cap.
- So we get a tax base of 108 043 zł.
- We owe a tax of 20 528 zł on it.
- On ryczałt, we take 9175,82 zł off the 120 000 zł we billed.
- So we get a tax base of 110 824 zł.
- We owe a tax of 13 299 zł on it.
- The DRA for April 2027 on ryczałt adds 1993,38 zł for 2026.
- We owe 11 months at 830,58 zł, but we paid just 7143,00 zł.
- On skala and 19%, ZUS owes us 432,53 zł and 432,55 zł for 2026.
- The April DRA leaves that sum out.
- ZUS pays it back when you ask.

## A law sets the least wage for 2027

- `Dz.U. 2026 poz. 1213` sets the least wage for 2027 at 4950 zł.
- We keep it in `data/sources/DU_2026_1213.txt`.
