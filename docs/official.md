# You can check each step on the sites of the state

- The app tells you what to pay and what to send.
- You can check each step on the sites of the state.
- Those sites are not ours, so they show what the office got.
- The app lists them in `Sprawdź u źródła`.
- `Start` and `Przelewy` each show that key at the top.
- Each site has a key that starts it in the browser.
- One more key makes a copy of its link.
- Each site also says what to type there, and what must match.
- You type your NIP on a site that ends in `gov.pl`, `zus.pl` or `eskladka.pl`.
- You type it on no site with some other end.
- You find the links in `apps/app/lib/official.dart`.

## The phone app stays on one site

- On the phone, a link to some other site does not open.
- The app then shows the name of that site.
- The sites of the state can send you to each other.
- They can send you to your bank too, so that you can log in.
- The code is in `apps/app/lib/site_lock.dart`, with the list of banks.

## The phone app types your data

- On the phone, the app types your own data into four of these sites.
- On the tax account site it types your NIP and asks for the code.
- On the ZUS site it types your NIP and your PESEL.
- You press the key `SPRAWDŹ` on that site.
- That site checks that a man, not a bot, asks.
- On the JPK site it types the code of your last JPK.
- Then it asks the site for the state of that JPK.
- On the CEIDG site it types your NIP and asks for your firm.
- The app gets that data from our server, at `GET /api/official/ids`.
- That needs your key, and the server keeps no copy of it.
- The PESEL comes from `tax.json`, so with no PESEL there it types none.
- The app checks the site name, and it fills each page once.
- It fills just an empty box, so it keeps what you typed.
- A site may change its form.
- Then the app types nothing, and you type it.
- The tax account site sends you on to `podatki-arch.mf.gov.pl`.
- That site has the form, so the app types there.
- The list of VAT firms asks you to solve a sum.
- So you type your NIP there.
- On the PC the app types nothing, as each site gets a new tab.
- The code is in `apps/app/lib/official_fill.dart`.

## PIT and VAT have one tax account

- You pay PIT and VAT to one tax account of your own: the `mikrorachunek`.
- `Generator mikrorachunku podatkowego` shows its code.
- You find it at `https://podatki.gov.pl/generator-mikrorachunku-podatkowego`.
- You type your NIP there.
- Its code must match `Konto` on the tax transfer in the app.
- `e-Urząd Skarbowy` lists each sum you paid, in `Rozliczenia`.
- You find it at `https://urzadskarbowy.gov.pl`.
- You use `profil zaufany`, `mObywatel` or your bank to log in.
- The site shows a sum the day after the office books it.
- So a bank transfer takes 2 work days or more to show.

## ZUS gives you an account of your own

- ZUS gives you an account of your own, the `rachunek składkowy`.
- `Wyszukiwarka numeru rachunku składkowego` shows its code.
- You find it at `https://eskladka.pl/Home`, a site of ZUS.
- The page `https://www.zus.pl/eskladka/wyszukiwarka-nrs` only shows a text on it.
- You type your NIP there, then your PESEL or your name.
- Then you press the key `SPRAWDŹ`.
- The site checks that a man, not a bot, asks.
- That site lacks one link of its key chain.
- So the web page tool of Android bans it.
- The app holds that link, a key of `Certum`, just for `eskladka.pl`.
- `Certum Trusted Root CA` signs that key, and Android trusts that root.
- We put that rule in `android/app/src/main/res/xml/network_security_config.xml`.
- Its code must match `Konto` on the ZUS transfer in the app.
- Each such code has `60000002026` in spots 3 to 13.
- `eZUS` shows what ZUS booked, in `Składki i salda`.
- You find it at `https://www.zus.pl/ezus/logowanie`.
- It also shows each month that you still owe.

## The app checks three things for you

- `Sprawdź u źródła` shows a card at the top: `Sprawdzone przez aplikację`.
- The server asks the sites of the state each time you start that page.
- It only reads there and sends no file (`GET /api/official`).
- First it seeks your NIP on the white list of the MF.
- The list may lack your firm.
- The card then says that this is fine for a firm that pays no VAT.
- When your firm is there, it checks the account on your last invoice.
- If that account is not on the list, the card warns you in red.
- Then it reads the code of each `UPO` of a `JPK_V7` in `provider-manual`.
- It asks the MF gate for the state of each code, as `Klient JPK_WEB` does.
- The card shows the month and what the gate said.
- Last, it asks the real `KSeF` for your invoices of the last 90 days.
- It needs a key from you: `ksiegowosc ksef read-key` takes it.
- The card shows the day the key ends, and warns you 14 days before.
- `KSeF` gives each key a life of 90 days, from the day you make it.
- The key holds that day, so the app knows the end day.
- No one can make a key last more than 90 days.
- From 14 days before the end, `remind` asks you for a new key each day.
- The app shows the same line on `Start` (`GET /api/ksef/key`).
- A tap on it shows the steps.
- It names each invoice of the provider that `KSeF` lacks.
- `apps/server/src/official-route.ts` holds the code.

## A site shows the state of each tax form

- `Klient JPK_WEB` shows the state of a `JPK_V7`.
- You find it at `https://e-mikrofirma.mf.gov.pl/jpk-client/status`.
- That site shows a phone no form.
- So the phone tells the site that it is a PC.
- You type the code of the send, 32 signs long.
- The `UPO` shows that code as `Identyfikator dokumentu`.
- State 200 means the MF took the file.
- Each other state means the MF did not take it.
- That site does not know the files of the MF test gate.
- `Status e-Deklaracji` does the same for the PIT of the year.
- You find it at `https://klient-eformularz.mf.gov.pl/declaration-client/status`.
- `e-Urząd Skarbowy` lists the forms you sent too.

## KSeF shows each invoice

- `Aplikacja Podatnika KSeF` lists each invoice you sent to the real `KSeF`.
- You find it at `https://ap.ksef.mf.gov.pl/`.
- Its KSeF code must match the one in the app.
- The KSeF test site holds the tries with fake data.
- You find it at `https://ap-test.ksef.mf.gov.pl/`.
- After a send, the app shows a key: `Sprawdź w KSeF`.
- It starts the KSeF page of that one invoice.
- The `QR` code on the PDF holds the same link (`KOD I`).
- The server sends it as `link` when it ends `POST /api/invoices`.
- The MF lists the due dates and the breaks of `KSeF` on a site.
- You find it at `https://ksef.podatki.gov.pl/`.

## The state keeps two lists of firms

- `Wykaz podatników VAT` holds the white list.
- You find it at `https://wykazpodatnikowvat.mf.gov.pl/`.
- You type your NIP there.
- The list holds only firms that pay VAT.
- The list lacks a firm that pays no VAT.
- The app counts that as fine.
- If you pay VAT, it must show the account your client pays to.
- If it does not, you add that account in `CEIDG`.
- `CEIDG` shows the file of your firm.
- You find it at `https://www.biznes.gov.pl/pl/wyszukiwarka-firm/`.
- There you check the name, the street and the `PKD`.
- You also check that the firm still works.

## Each transfer shows its two sites

- In `Przelewy`, a tap on a transfer shows two keys.
- `Sprawdź numer konta` shows the site with the account code.
- `Czy wpłata doszła` shows the site with the sums you paid.
- For ZUS, they show the ZUS search and `eZUS`.
- For tax, they show the tax account site and `e-Urząd Skarbowy`.
- The phone shows each site on a page of the app.
- That page shows the real name of the site at the top.
- A lock next to it means the link starts with `https`.
- A bar shows how much of the site came.
- The back key of the phone takes you one step back on the site.
- Its `X` key takes you back to the app.
- One more key starts the site in a browser of the phone.
- The page tells the site that it is Chrome.
- Then `e-Urząd Skarbowy` lets it in: it bans the web page tool of Android.
- The page shows no site with a bad key chain.
- The page tells you so at the top.
- The phone holds no site with plain `http`.
- The PC starts each site in a new tab of the browser.
- The PC can not show them in the app: each site bans that.
- If no tab starts, the app shows the link to type.
