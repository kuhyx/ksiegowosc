# We set our app next to the provider app

We checked the provider app on 2026-12-09.
We read its web site and its help.
On 2026-12-10 we saw 20 shots of its screens from the phone.
We keep those shots off the repo, since they hold real data.

## The provider app has four tabs

- Its first tab, `Start`, shows the sums to keep for tax this month.
- It also shows the cash in a linked bank.
- Our `Start` shows it too, once you link a bank.
- `Przychody` lists the sales, with a `+` key for a new one.
- It makes five kinds: VAT, `zaliczkowa`, `korygująca`, `marża` and `proforma`.
- It marks each sale as paid or not.
- `Koszty` lists the costs.
- You add a cost from a shot of the bill.
- A scan then reads its fields.
- `Księgowość` lists what you owe to ZUS, PIT and VAT, by due day.
- `Opłać z biura` pays it from the app.
- A push note tells you of each due day.
- You turn each kind of note on or off.
- The app lets you talk to your provider clerk.
- The help says: each new cost sets the tax sums again.

## Our app now has the same tabs, and it just reads

- Our `Start` tab shows the sums of the year and of each month.
- It shows the gain too.
- `Start` holds the list of sales, like `Przychody`.
- `Start` holds the list of costs, like `Koszty`.
- Our `Terminy` tab does the job of `Księgowość`.
- Our `Przelewy` tab shows each field of a transfer, with a copy key.
- We pay each bill by hand in the bank.
- Our `Zapytaj` tab asks the tax agent, where the provider has a clerk.
- Our `Kontrola` tab sets our sums next to the provider's sums.
- Our `Co się bardziej opłaca` page sets the tax forms side by side.
- The provider has no tab like these last two.

## We leave some gaps by choice

- We make no sales and add no costs.
- The provider makes them, and our app just reads them.
- So the app sends nothing to the provider, the bank, ZUS or the MF.
- For the same cause, the app pays no bill.
- The provider keeps the costs, so we need no scan of a bill.

## We closed three gaps on 2026-12-09

- Each sale now shows its paid mark and its due day.
- `Koszty wg kategorii` shows the costs of each kind, with a bar.
- A card on `Start` shows the sum to keep for tax and ZUS.
- It adds what you must pay in the next 40 days.

## We closed the push gap on 2026-12-10

- The PC shows a note each day (`remind`), and now the phone does too.
- The app gets it from the PC with no other app (`docs/push.md`).
- The provider gives you a switch for each kind of note.
- Our app sends one note a day, and Android turns it on or off.

## We closed the bank gap on 2026-12-10

- A card on `Start` now shows the cash on the firm's bank account.
- It reads the bank lines that `bank` saved on the PC (`docs/bank.md`).
- It shows the sum left after the last line, and that line's day.
- So the card shows the sum of the last `bank` run.
- The app asks the bank nothing.
- The app hides the card when the PC has no saved line.
- The bank of the provider turned down the link.
- So the app shows no card for now.
- You get the card back with a link to a bank of your own.

## We closed the look gaps on 2026-12-10

- The provider's lists put the invoices of each month in one card.
- Each invoice shows who it is for, its code, a mark and its sum.
- Our lists show the same things.
- They put a check by each KSeF code.
- A green mark says paid, and a red one says late.
- A third mark says that the client still has to pay.
- The provider has a search field, chips that pick and a sort.
- Our lists have them too.
- The provider app shows round keys at the top of its `Start`.
- It shows big sums in cards.
- Ours has both now.
- Its stats page shows a bar chart of each month.
- Our `Start` shows one too.
- Its stats page shows a bar of the gain up to the tax step.
- Our `Start` shows that bar too, for the skala.
- The provider card `Podatki i ZUS` lists each sum with its due day.
- Our card lists each sum to keep for tax with its due day too.
- One shot showed our sign-in with Android's raw error text.
- Now it says in plain words that the time ran out.
- Or it says that you quit.

## We closed the size gaps on 2026-12-10

- On our phone, you had to scroll five of our screens.
- Now each tab fits: each row is short, and a tap shows the rest.
- The tax bar on `Start` now shows the step of the form you use.
- The app now shows the files of the firm, like the provider does.
- It just reads them, and the phone can add a file to the PC.
- Our sales list has a `Nowa faktura` key, as the provider has.
- It shows a grey mock form that sends nothing.

## We still leave these gaps by choice

- The provider makes invoices, and it sends bank transfers.
- It adds costs from a shot of the bill.
- These all write data, and our app just reads.
- Our invoice form just shows how it would look.
- The provider app shows blue text on light grey.
- Ours keeps the dark look of all our apps.

## We took the facts from these sites

- `https://help.provider.example/articles/115000078190-Aplikacja-mobilna`
- `https://help.provider.example/articles/36936752084882`
- `https://apps.apple.com/pl/app/provider-faktury-i-ksi%C4%99gowo%C5%9B%C4%87/id875266244`
