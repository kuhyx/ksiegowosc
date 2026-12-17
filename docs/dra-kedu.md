# We make the ZUS DRA as a file for eZUS

## One command makes the file

```sh
bun tools/provider-export/src/cli.ts dra [YYYY-MM]   # it makes the DRA, for last month if you give none
```

- The command reads the last snapshot. It calls no server.
- It saves the file in `~/.local/share/ksiegowosc/dra/<month>.xml` (mode 600).
- It prints the `DRA` as `<month>.pdf` next to it, for you to read.
- The `PDF` is our print, so it proves nothing: eZUS gives the proof.
- It prints our sums and the provider's sum for the month.
- `DIFF` tells you the two sums do not match.
- Then you check the books before you send.
- You load the file in eZUS and check it there.
- Then you sign it and send it.
- eZUS has no API for us, so you do the send.
- You must send the DRA for a month by day 20 of the next month.

## The tool needs your PESEL

- The provider's API shows just the first 6 digits of your PESEL.
- So you type it once into `~/.config/ksiegowosc/tax.json`, with this command:

```sh
bun tools/provider-export/src/pesel-cli.ts
```

- The screen shows no digit while you type, and you type it twice.
- The command keeps the rest of the file, and the file stays mode `600`.
- The tool checks that it starts with the 6 digits the provider shows.
- It also checks the last digit of the PESEL and of the `NIP`.
- The tool takes your birth date from the PESEL.
- It takes the `NIP`, the `REGON` and your name from the provider.

## The file meets the ZUS rules

- ZUS gives the form of the file as `KEDU 5.7`.
- The `EWD` spec 2.27 holds that form.
- ZUS has used that spec since `2026-04-25`.
- We got both files from a page on the ZUS `BIP` site.
- The page has the name `Dokumenty ubezpieczeniowe`.
- The tool checks the schema by its `SHA-256`, as with the MF ones (`packages/xml/src/xsd.ts`).
- Each test file must pass that schema with `xmllint`.
- The ZUS guide to the DRA shows a firm that pays for one man.
- Part 1 of the spec (`Załącznik 1`) tells what goes in each field.
- We keep both in `data/sources` (git does not track them).

## Each block of the form gets these facts

- Block `I` gets code `6`, since we send by day 20.
- It then gets `01` and the month.
- Block `II` gets the `NIP`, the `REGON` if you have one, and the PESEL.
- It also gets your last name, first name and birth date.
- Block `III` gets one insured man and the 1.67 % rate for harm at work.
- In block `IV`, you pay all of your social ZUS on your own.
- So fields 01-03 hold the same sums as fields 04-06.
- Fields 04-06 hold the part the insured pays.
- And fields 19-21 hold the same sums as fields 22-24.
- The fields for the payer, the state and the funds get zero.
- Field 37 of `IV` holds the social ZUS to pay.
- Block `VI` gets the health part in fields 02, 05 and 07.
- Block `VII` gets the part for the `FP` and `FS` funds.
- On low ZUS, that part gets zero.
- Field 02 of `IX` gets the whole sum to pay.
- Block `X` gets the code of your title.
- On low ZUS, you use the code `0570 0 0`.
- On `ulga na start`, you use the code `0540 0 0`.
- Then `X` gets the base of each social part.
- It gets the base for sick pay just if you chose that cover.
- On `ulga na start`, block `X` gets just the health base.
- Block `XI` gets `true` in `p1`, since you pay tax on skala.
- On `19%`, block `XI` fills `p5` to `p8` and leaves `p1` to `p4` out.
- It also gets last month's gain, the health base and the health part.
- The gain leaves out the social ZUS paid in that month (`art. 81 ust. 2a`).
- The form takes no sum less than zero, so a loss shows as zero.
- The health base takes at least the least wage on 1 February.
- From `2026-02` that floor takes the full least wage again: 4806 zł.
- Block `XIII` gets the day we made the file.
- The spec tells us to leave three things blank.
- It means the state fields, the top part and `id_PL`.
- So we fill none of them.

## The April DRA squares the health part of last year

- The April DRA also holds the health sum for the whole year (block `XII`).
- The tool fills that block for each form you had last year.
- After skala it fills `p4` to `p12`, like case 10 of the ZUS guide.
- `p5` gets last year's gain, less the social ZUS you paid in that year.
- `p8` takes that gain, or the floor when the floor is more.
- The floor takes the least wage on 1 February times your months of health ZUS.
- The tool counts those months from February to the next January.
- For 2026 that makes 8 months, June to January, so `38,448 zł`.
- `p9` takes `9%` of `p8`.
- `p10` sums the health part of each of those months.
- `p11` or `p12` shows what you pay on top, or what ZUS owes you.
- `p28` and `p29` sum the same for all forms.
- The tool leaves out `p7`, since we use no tax cut there.
- After `liniowy` it fills `p13` to `p20` with `4.9%` of the gain.
- On `liniowy` the sum takes at least `9%` of the floor (case 71).
- After ryczałt it fills `p21` to `p27` (see `docs/ryczalt.md`).
- A top-up joins April's health part in blocks `VI` and `IX`.
- ZUS does not take what it owes you off April's sum.
- To get it back, you send ZUS a `RZS-R` in eZUS.
- A firm that ran no month last year gets no block `XII`.

## A new form sets the January health part

- ZUS set the rule in a 2023 note. The tool keeps a copy in `data/sources/zus-styczen-zmiana-formy.txt`.
- You pay January's health part by the new form.
- If the new form is skala or `19%`, December gave no gain on it.
- So the base takes the least wage on 1 February of last year.
- The health part takes `9%` of that base: `432.54 zł` for January 2027.
- On ryczałt, the January sales set the health part, like any ryczałt month.
- Then the next April DRA holds two forms in block `XII`.
- The old form's part covers February to December.
- On skala or `19%`, January gets its own part.
- That part has a gain of zero and the floor as the base.
- You paid the floor in January, so that part comes to zero.
- The tool puts a ryczałt January in the next year's ryczałt part.
- `tools/provider-export/src/dra-form-change.test.ts` checks each case.

## The tool does not do all of the DRA work

- It does not make a fix of a DRA that you sent.
- It does not make a DRA for staff.

## The tool's sums match the provider's

- On `2026-12-07` we ran it on the real books for June to November 2026.
- For that run we used a fake PESEL with the right first 6 digits.
- Each month's sum matched the provider's to the grosz.
- Each file passed the schema. Then we wiped the files.

## Each month you run one command

```sh
ksiegowosc month
```

- It gets fresh books from the provider when the last copy is a day old.
- It makes the DRA for last month and checks it with the ZUS schema.
- It puts a copy in `~/Downloads`, so eZUS finds it fast.
- It starts eZUS in the web app on this PC.
- It shows each sum you still owe, with the bank fields.
- It shows a `QR` code for the ZUS sum.
- You scan that code in the mBank app.
- It puts the ZUS bank code in the clip board too.
- For the tax, you fill the tax form in the bank by hand.
- A `QR` code can not hold the fields of that form.
- The note each day tells you to run this command.

## When the provider sends your DRA

- Staff at the provider can send the DRA for you.
- In eZUS, the page `Sprawy płatnika` shows a `ZUS-PEL` then.
- You should not send our DRA too.
- ZUS takes a second DRA for the same month as a fix.
- You put this line in `tax.json`: `"draFiledBy": "accountant"`.
- Then `ksiegowosc month` does not send or copy the DRA.
- It still makes our DRA, to check theirs.
- You view their DRA as a `PDF` from eZUS, in `Firefox`.
- `month` finds the file and keeps it in `provider-manual`.
- It reads the sum from the file and checks it with ours.
- It says `same` when the sums match, and `DIFF` when not.
- On `DIFF`, you ask the provider why.
- You still pay ZUS each month: the pay list shows it.
- ZUS can move you to a new plan on 1 January.
- Then the year-end mail asks her to send the `ZWUA` and `ZUA`.
- If she said yes by mail already (`zusAgreed` in `accountant.json`), it only sums up that deal.
- It gives her the codes, the day and the last day to send them.
- It asks her to say so if you must send them.
- The note of each day says it with the two forms.
