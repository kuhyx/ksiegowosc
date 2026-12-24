# We set our app next to the provider app

A bookkeeping app of a provider often has the parts below.

## Such an app has these parts

- A start page with the sums to keep for tax.
- A list of sales and a list of costs.
- A list of what you owe to ZUS, PIT and VAT, by due day.
- A push note for each due day.

## Our app now has the same tabs, and it just reads

- Our `Start` tab shows the sums of the year and of each month.
- It shows the gain too.
- `Start` holds the list of sales, like `Przychody`.
- `Start` holds the list of costs, like `Koszty`.
- Our `Terminy` tab does the job of `Księgowość`.
- Our `Przelewy` tab shows each field of a transfer, with a copy key.
- We pay each bill by hand in the bank.
- Our `Zapytaj` tab asks the tax agent, in place of a clerk.
- Our `Kontrola` tab sets our sums next to the provider's sums.
- Our `Co się bardziej opłaca` page sets the tax forms side by side.

## We leave some gaps by choice

- We make no sales and add no costs.
- The provider makes them, and our app just reads them.
- So the app sends nothing to the provider, the bank, ZUS or the MF.
- For the same cause, the app pays no bill.
- The provider keeps the costs, so we need no scan of a bill.

## We closed three gaps

- Each sale now shows its paid mark and its due day.
- `Koszty wg kategorii` shows the costs of each kind, with a bar.
- A card on `Start` shows the sum to keep for tax and ZUS.
- It adds what you must pay in the next 40 days.

## We closed the push gap

- The PC shows a note each day (`remind`), and now the phone does too.
- The app gets it from the PC with no other app (`docs/push.md`).
- Our app sends one note a day, and Android turns it on or off.

## We closed the bank gap

- A card on `Start` now shows the cash on the firm's bank account.
- It reads the bank lines that `bank` saved on the PC (`docs/bank.md`).
- It shows the sum left after the last line, and that line's day.
- So the card shows the sum of the last `bank` run.
- The app asks the bank nothing.
- The app hides the card when the PC has no saved line.
- Some banks may turn down the link.
- Then the app shows no card.
- You get the card with a link to a bank that lets it in.

## We closed the look gaps

- Our lists put the invoices of each month in one card.
- Each invoice shows who it is for, its code, a mark and its sum.
- They put a check by each KSeF code.
- A green mark says paid, and a red one says late.
- A third mark says that the client still has to pay.
- They have a search field, chips that pick and a sort.
- `Start` shows round keys at the top, big sums in cards, and a bar chart of each month.
- A card lists each sum to keep for tax with its due day.
- Our sign-in shows no raw error text of Android.
- It says in plain words that the time ran out.
- Or it says that you quit.

## We closed the size gaps

- On a phone, each tab fits: each row is short, and a tap shows the rest.
- The tax bar on `Start` now shows the step of the form you use.
- The app now shows the files of the firm, too.
- It just reads them, and the phone can add a file to the PC.
- Our sales list has a `Nowa faktura` key.
- It shows a grey mock form that sends nothing.

## We still leave these gaps by choice

- The provider makes invoices, and it sends bank transfers.
- It adds costs from a shot of the bill.
- These all write data, and our app just reads.
- Our invoice form just shows how it would look.
- The app keeps a dark look.
