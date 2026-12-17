# This note sets the law for a fix, late tax, and interest

We checked this law on 2026-12-08.
We keep a copy of each source in `data/sources/` (out of git).
We keep the tax code (`Ordynacja podatkowa`) in `DU_2026_622`.
We keep the code of tax crimes (`KKS`) in `DU_2025_633`.
We keep the ZUS act in `DU_2026_1474`.
We keep the health act in `DU_2025_1461`.
We keep the MF rule on how we count interest in `DU_2021_703`.
We keep the MF note with the rate in `MP_2026_269`.
We keep the code in `packages/domain/src/interest.ts` and `czynny-zal.ts`.

## We fix a wrong form with a new one

- We send a new form with the fix.
- The new form takes the place of the old one.
- The tax code gives that rule in `art. 81`.
- If the fix makes us owe more tax, we pay it with interest.
- We pay on the same day that we send the fix.
- Then the fix keeps us safe from a fine.
- The code of tax crimes gives that rule in `art. 16a`.
- That rule asks us to pay the tax at once.
- That rule gives no help once the state has a case on it.

## The state sets the rate from the rate of the NBP

- The tax code sets the rate in `art. 56`.
- It takes twice the `lombard` rate of the NBP, plus two points.
- The law sets a floor of `8%` a year on the rate.
- The NBP set the `lombard` rate to `4.25%` from `2026-03-05`.
- So we pay `10.50%` a year from that day.
- The MF note `M.P. 2026 poz. 269` gives the same rate.
- Up to `2026-03-04`, we would have paid `11.00%`.
- The NBP kept its rates at its last meet, on `2026-12-02`.
- A new rate starts on the day the NBP rate moves (`art. 56c`).
- So each time the NBP rate moves, we add a row to `LOMBARD`.
- The half rate gives `5.25%`, and the high rate gives `15.75%`.
- The high rate hits only VAT.
- It hits VAT only when a state check finds a gap.

## We count the interest by one rule

- The MF rule (`§ 2`) gives the sum: debt × days × rate / `365`.
- We start the count on the day after the due day (`art. 53 § 4`).
- We end the count on the day we pay, and we count that day.
- We put each day off in the count too.
- If the rate moved in that time, we count each part on its own.
- Then we add the parts and round the sum once.
- We round the sum to whole `zł` (`art. 63 § 1`).
- We drop a tail of less than `50 gr`.
- We lift a tail of `50 gr` or more to a whole `zł`.
- We owe no interest up to `8.70 zł` (`art. 54 § 1 pkt 5`).
- That floor makes three times the post fee for a sent-with-proof note.
- The post has charged `2.90 zł` for that since `2024-01-01`.
- We test that floor on the sum before we round it.

**A case from the tests:** we owe `10,000 zł` and pay `31` days late.
The sum: `10,000` × `31` × `10.5%` / `365` gives `89.18 zł`.
So we pay `89 zł`.

**A case from the tests:** we owe `1,170 zł` of PIT for a month.
We pay it `18` days late, and the sum comes to `6.06 zł`.
That falls short of `8.70 zł`, so we owe no interest.

## A quick fix cuts the rate in half

- The tax code gives the half rate in `art. 56a`.
- We must send the fix in `6` months from the form's due day.
- Then we must pay the tax in `7` days from the fix.
- If a term ends on a day off, the next work day ends it.
- The tax code gives that rule in `art. 12 § 5`.
- We lose the half rate if the state warned us of a check first.
- We also lose it if a state check led us to the fix.

**A case from the tests:** we owed the JPK of October on `2026-11-25`.
We may fix it with the half rate up to `2027-05-25`.

## ZUS has its own floor and no half rate

- The ZUS act takes the rules of the tax code, but not `art. 56a`.
- The ZUS act gives that rule in `art. 23 ust. 1`.
- So ZUS gives no half rate.
- ZUS takes no interest up to `1%` of the least wage.
- That floor makes `48.06 zł` in 2026, and `49.50 zł` in 2027.
- The health act sends the health contribution down the same path.
- The health act gives that rule in `art. 87 ust. 1`.
- ZUS has no form of `czynny żal`, so we pay the debt and the interest.
- If we pay or file late, a court may fine us up to `46,000 zł`.
- The ZUS act gives that rule in `art. 98`.

## A late form needs a note to the tax office

- The code of tax crimes treats a late form as a small crime.
- It sets that rule in `art. 56 § 4`.
- A note to the tax office (`czynny żal`) can spare us the fine.
- The code of tax crimes gives that rule in `art. 16`.
- We may send the note through `e-Urząd Skarbowy` (`art. 16 § 4a`).
- We must pay the whole tax by the day the office sets.
- So we send the late form and pay all on the same day.
- Then we send the note at once.
- The note gives no help once the office knows of the act.
- The note gives no help once the office starts a check.
- If we pay late once, the code sees no crime.
- Only late pay time and time again makes a crime.
- The code gives that rule in `art. 57 § 1`.

## The tool tells you what to do

- The command `cli.ts odsetki` counts the interest.
- It takes `AMOUNT DUE [PAID] [zus|reduced|raised]`.
- The command `cli.ts korekta` lists the steps for one case.
- It takes `KIND FORM PERIOD DUE AMOUNT [PAID] [draft] [REASON]`.
- `KIND` takes `wrong-return`, `late-filing` or `late-payment`.
- For a wrong form, the tool checks the half rate on its own.
- For a late form, the tool writes a `czynny żal` draft.
- If we pay late, the tool writes one only when you add `draft`.
- It saves the draft in `~/.local/share/ksiegowosc/korekty/`.
- Only you can read that file.
- The tool sends it to no one.
- You read it, fix the facts, sign it, and send it.
- The draft takes the word forms of a man.
- The draft says that we did not mean to do it.
- It also says that we got no mail from the office first.
- You check that both hold true before you sign.

## We still ask these points

- Do we owe PIT interest after the day we send the PIT-36?
- Some sites give that rule for a month's PIT after the year ends.
- The tax code gives that rule only in `art. 53a`, for a state case.
- The tool counts the days up to the pay day.
- So the tool may give too high a sum, but never too low.
- Who keeps `LOMBARD` up to date?
- The tool warns us when a pay day comes after the last check.
