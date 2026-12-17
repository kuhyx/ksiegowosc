# This note sets the rule for the bank account of a seller

We checked this law on 2026-12-08.
We keep a copy of each source in `data/sources/` (out of git).
We keep the PIT act in `DU_2026_592`.
We keep the tax code (`Ordynacja podatkowa`) in `DU_2026_622`.
We keep the act on firms (`Prawo przedsiębiorców`) in `DU_2026_1484`.
We keep the code in `tools/provider-export/src/wl.ts`.
The command `bun tools/provider-export/src/cli.ts wl` runs the check.
The MF page [`api-wykazu-podatnikow-vat`](https://www.gov.pl/web/kas/api-wykazu-podatnikow-vat) sets the API rules.

## The rule hits one big deal

- The act on firms sets the rule in `art. 19`.
- The rule hits a deal with a firm.
- The rule hits a deal worth more than 15,000 zł.
- We count the whole deal, though you pay it in parts.
- For a deal in euro, we take the NBP rate.
- We take the rate from the work day that comes first, then the deal.
- For such a deal, you must pay the sum through a bank.
- You must not pay it in cash.
- The act does not say net or gross.
- We count the gross sum, so the tool flags more costs.

## A wrong account takes the tax cost from you

- The PIT act sets this in `art. 22p`.
- It hits a big deal with a firm that pays VAT.
- You lose the cost if you pay it in cash.
- The `Biała lista` must show the account on the day you send the cash.
- If not, you lose the cost.
- Some invoices ask you to split the VAT (`mechanizm podzielonej płatności`).
- If you skip the split, you lose the cost too.
- If you took the cost first, you cut your costs then.
- You cut them in the month of the payment.
- Your costs may not hold that much.
- Then you add the sum to what you earn.

## A wrong account also ties you to the VAT of the seller

- The tax code sets this in `art. 117ba`.
- It hits you as a firm that pays VAT.
- The seller may owe the state its VAT.
- Then the state may make you pay that VAT too.
- It takes only the VAT of that one invoice.

## A form in 7 days saves you from both

- You may have to pay to an account that the list lacks.
- Then you send the `ZAW-NR` form to your own tax office.
- You send it in 7 days from the day you send the first cash there.
- The PIT act gives the 7 days in `art. 22p ust. 4`.
- The tax code gives the 7 days in `art. 117ba § 3`.
- With the form on time, you keep the cost and stay safe on VAT.

## The law checks the list on the day you pay

- The law reads the list on the day you send the cash.
- The date of the invoice plays no part in this.
- The API of the provider gives us no date when you paid a cost.
- So `cli.ts wl` checks the list on the date of the invoice by default.
- The command `cli.ts wl 2026-12-08` checks the list on the day you give.
- On the day you pay, you run it with that date.

## The tool asks the MF for each big cost

- It reads the costs from the last provider snapshot.
- It picks each cost worth more than 15,000 zł gross.
- It sends the NIP, the account and the date to the MF.
- It makes the `check` call of the MF API.
- The MF gives `TAK` or `NIE`, with a code for the check.
- The code proves you checked, so the tool prints it.
- You keep the code with the invoice.
- The API of the provider holds no account of a seller for your costs.
- So the tool asks you to check such a cost by hand.
- The page [`wykazpodatnikowvat.mf.gov.pl`](https://wykazpodatnikowvat.mf.gov.pl/) does the same check.
- The tool sends only a `GET` to `wl-api.mf.gov.pl`.
- The tool needs no key.
- A test stops it from use of each host but that one.

## The MF caps the use of the API

- The `check` call takes 5,000 checks a day.
- The `search` call takes 100 calls a day.
- Each `search` call takes 30 firms at most.
- Past a cap, the MF may block the API till twelve at night.
- That block shuts the search page of the MF too.
- We use only `check`, a few times a month.

## None of your costs needs the check now

- On 2026-12-08 we found no cost of yours near 15,000 zł.
- Your top cost so far had a gross sum of 442 zł.
- So the check does not hit you now.
- A big buy, such as a car, will need it.
