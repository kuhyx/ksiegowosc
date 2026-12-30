# The spend tool shows where your cash goes

## You run it on the lines the bank tool got

```sh
ksiegowosc bank spend          # it reads the last 12 months
ksiegowosc bank spend 3        # it reads the last 3 months
ksiegowosc bank spend find shop    # it lists each line with that word, and the sum
ksiegowosc bank cap shop 200       # a limit of 200 zł a month for the lines with that word
ksiegowosc bank wait shoes 100     # sleep on a buy; the next morning the note asks if you still want it
```

- It reads each `ops*.json` file in the bank folder.
- So it sees all your linked accounts at once.
- It sends no data out, and it can not pay.

## Each line gets a group and a name

- A list of words maps each shop to a group.
- `phone` and `delivery` name two such groups.
- You can add a shop of your own in `~/.config/ksiegowosc/merchants.json`.
- It holds rows like `["shopping", "MY SHOP", "My Shop"]`: the group, the words on the line, the name.
- For a card buy, the tool takes the name from the title.
- The title holds the name at its start.
- The tool puts a line to your own name in `own`.
- It puts a top up of `Revolut` or `Wise` there too.
- It does not count these lines as spent.
- A line may pay a tax or `ZUS` sum from the books.
- The tool puts that line in `tax`.
- `mBank` may round up each card buy and move the rest to your goals.
- The tool puts those lines in `savings`.
- The tool puts a line to a person's name in `people`.
- When a shop pays you back, the tool takes that sum off its group.

## It lists the bills that come back each month

- The tool marks a bill as one that comes back.
- It needs a line with its name in 3 months or more.
- For a shop, it needs the same sum each time, too.
- The tool takes the mean of the last 3 months.
- That mean gives the cost of a month.
- It flags a bill that cost less at the start.
- It flags a bill with no line in the last 45 days.
- So you can check that bill by hand.

## It gives you hints to cut

- A firm that keeps your books costs you a fee each month.
- When a bill goes up, it tells you to ask for the old price.
- One phone firm takes two sums each month: do you need both lines?
- You may pay the bill of a phone or an app as you.
- The books then show no cost for it.
- If the work needs it, a bill to the firm cuts your tax.
- A firm took the same sum twice in 3 days: did it charge you twice?
- The tool shows the fees of the bank.
- It warns you of three or more health or car plans.
- It shows what you spend on food to your door.
- It shows the same for small shops and for meals out.
- Each hint shows the sum it may save in a year, where it can.

## It watches the limits you set for a month

- `bank cap shop 200` sets a limit of 200 zł a month.
- The limit counts each line with that word, as `spend find` does.
- A refund takes its sum off; a move to your goals does not count.
- `bank cap` shows each limit: the sum so far, and the sum at this pace.
- `bank cap shop off` ends the limit.
- The daily timer fetches the lines, then checks each limit.
- The morning note tells you when you pass 80% of a limit.
- It tells you when you pass the limit, too.
- From day 7, it tells you when the pace runs over the limit.
- With no line in 3 days, the bank link has stopped.
- Then the note asks you to link the bank, since the sums mean nothing.

## It makes you sleep on a buy

- `bank wait shoes 100` puts a thing you want on the list, with its price.
- Do it before you pay, when the thing can wait a day.
- Once a night has passed, the morning note asks if you still want it.
- It means the next day, and 12 hours at least.
- `bank wait shoes bought` takes it off the list.
- `bank wait shoes drop` takes it off, too.
- Each drop adds its price to what the list has saved.
- `bank wait` shows the list, and the sum it has saved.
- It does not see the shop: it knows only what you put on the list.

## It reads what you bought on Allegro

```sh
ksiegowosc bank allegro list.txt   # adds the orders of the page you copied
```

- Allegro has no API for what you bought.
- The tool does not read your mail.
- So you open `allegro.pl/moje-allegro/zakupy/kupione`.
- You press `Pokaż więcej` till the list ends.
- Then you copy the whole page: `Ctrl+A`, `Ctrl+C`.
- You save it to a file, and give the file to the tool.
- The tool reads each order: the day, the title, the sum and the items.
- It skips an order that says `Zakup anulowany`.
- A paste adds only the new orders, so you may paste the same page twice.
- Two same orders on one day stay two.
- It keeps the orders in `~/.local/share/ksiegowosc/allegro/orders.json`, for you alone.
- Then you need only the new orders: click `Pokaż więcej` till you see the ones you added.
- When the last paste is over 30 days old, the morning note asks for a new one.
- `ksiegowosc bank allegro setup` runs it for you each day in the browser.
- It adds the extension `tools/bank/allegro-ext` to the browser, and a host that hands the page to the tool.
- While the browser is open, the extension opens the page in a tab at the back, then shuts it.
- It waits for the list of orders to show, up to a minute and a half.
- It never takes your mouse or your keys.
- It runs in your own browser with your login, since Allegro blocks a browser run by a script.
- The tool reads the list `kupione` only, not the cart or a thing's own page.
- If the page shows no orders (you are logged out, or Allegro asks if you are human), the tab stays open.
- Log in or answer in that tab, and the orders come in from it.
- If not, it tries again a day later; the morning note still asks after 30 days.
- With the browser shut, the morning run of `ksiegowosc-remind` reads the page.
- The tool `tools/bank/src/allegro-hidden.ts` does it after 20 hours with no new orders.
- A Helium that `helium-resident` keeps running with no window counts as shut: it ends first, and starts again after.
- It starts the browser with your profile on a screen no one sees (`xvfb-run`).
- The browser opens on the page, and the extension reads it.
- Once the orders are in, it shuts the browser, in about a minute.
- With no orders after 5 minutes, it shuts the browser too.
- If you start the browser in that minute, you see no window.
- Then you start the browser again a minute later.
- The page puts a no-break space in `100,00 zł`, and the tool reads it.
- It reads `SZCZEGÓŁY ZAKUPU` in capitals, too.
- A change to `content.js` takes effect when the browser starts again.
- A change to `background.js` needs `Reload` on the extension in `chrome://extensions`.
- Without it, the browser keeps the old `background.js`, also after a restart.

## Where the lines stay

- The orders and the bank lines stay in files on the PC.
- They leave this PC in no other way.
- The app of the firm shows none of this.
