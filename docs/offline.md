# The phone app does its work with the PC off

## The phone keeps a copy of what the PC sends

- You may turn the PC off, or its server may stop.
- The phone can lose the net too.
- The app still starts and shows the last data it got.
- Each time the server sends the app data, the app keeps a copy.
- The app keeps it in its own folder (`noBackupFilesDir/offline`).
- Android keeps that folder out of each backup.
- With no word from the PC, the app shows the copy.
- The app moves the day of the copy to the day of the phone.
- So the app still shows a thing due now as due now.
- The app keeps no copy of your NIP and PESEL (`/api/official/ids`).
- It keeps no copy of `/api/backup` too.

## The app gets a fresh copy each hour

- The app gets each tab when it starts or comes back on screen.
- It does this once an hour at most (`lib/offline_sync.dart`).
- It gets the books of this year and each past year.
- It ends the list at the first year with no books.
- It gets each step list of the `Kontrola` tab.
- It gets each shot of a guide too.
- With `Wi-Fi` it gets the files of `Dokumenty firmy` too.
- It gets the first 30 `PDF` sheets, and skips a file of `20 MB` or more.
- The sheets and shots take `300 MB` at most.
- The app drops the old ones first.
- The app does not get the checks of the state's sites (`/api/official`).
- Those checks ask the `MF` each time, so the app shows the last one.

## A bar says the PC is not there

- The app shows a bar on top of the row of tabs.
- The bar shows the words `Komputer nie odpowiada`.
- With no net, it shows `Telefon nie ma internetu`.
- The bar shows the time of the data, like `dane z 02.01 10:00`.
- The app waits 8 seconds for the PC, then shows the copy.
- The app tries the PC each minute.
- It tries the PC once more when it comes back on screen.
- The key `Spróbuj teraz` on the bar tries the PC at once.
- When the PC is back, the app hides the bar.
- Then each tab loads its data once more.
- The `Zapytaj` tab keeps your talk all the same.

## The phone keeps some things till the PC is back

- The phone keeps a file for `Z telefonu`.
- The app then sends the file on its own.
- The phone keeps a question for the agent too.
- The `Zapytaj` tab then shows what the agent says, on its own.
- The phone keeps an invoice too.
- But the app never sends it to `KSeF` on its own.
- You send it by hand from the list `Czeka na komputer`.
- The app asks you once more first.
- The bar says how much waits, like `2 czeka`; a tap shows the list.
- In the list you can send all now, or drop one.
- The phone keeps these things when the app starts again.
- It keeps them when you sign out too.

## The phone makes its own note with the PC off

- Each time it gets a fresh copy, the app hands Android what is due.
- The list holds each row you still must pay, and each step of the `Kontrola` plan still to do.
- Android checks the list each 6 hours, with or with no net (`LocalNotes.kt`).
- The PC's note may not reach the phone for 20 hours.
- Then the phone asks the Tasks app what it has for today, and shows that part of the list as its own note, once a day.
- What is due today or late is in the note in any case.
- It marks each row as the PC does: `TOMORROW`, `TODAY` or `LATE`.
- The note's last line says the list comes from the copy.
- When you sign out, the app drops the list.

## The app drops the copy when you sign out

- The app drops the copy when you sign out, PC on or off.
- It drops the copy when the server ends the session (`401`) too.
- The phone still keeps the things that wait.
- A session lasts 7 days, so the copy lasts 7 days at most.

## Some things need the PC

- You need the PC to sign in.
- You need the PC to see how an invoice will look.
- You need the PC to run the checks of the state's sites.
- The page on the PC keeps no copy, since the server sends the page.

A question for the agent may be answered by the phone itself instead of waiting (docs/agent.md, "Zapytaj with the PC
off"); it then leaves this queue. The copy of the legal library is public law and our notes, so it stays after sign-out.
