# The phone shows the note of each day

- Each day the PC runs `remind`, which shows a note of what is due.
- Now the phone app shows the same lines as a note too.
- The app gets the note from our own server on the PC.
- The app does this on its own.
- It needs no other app on the phone and no push service.
- This needs no Google, no Google account and no key file on the PC.
- Only your own phone can read the note.
- The PC sends none of it to the provider, the bank, ZUS or the MF.

- With the PC off, the phone shows the due rows from its copy (`docs/offline.md`).

## The note names what the Tasks app has for today

- The Tasks app plans about one task for a day.
- The note names the steps and the duties that this plan has for today, and no other.
- What is due today or late is in the note in any case, each day, till it is done.
- `remind` asks `universal-todo-lock` on the PC for the plan (`tools/provider-export/src/tasks-today.ts`), and that asks the phone.
- When the plan can't tell, the note names only what is due today or late.
- Without `universal-todo-lock` on the PC, the note names each step from its first day, and each duty from 5 days before its day.
- Lines that are no task stay as they were: the bank link, a new health cap, a letter in `e-Doręczenia`, a key that ends.

## The steps of the timeline in the note

- Just before `remind`, the job runs `apps/server/src/plan-notes.ts`.
- It builds the server's app in its own process, never served, and asks it for `GET /api/plan`.
- It writes a line for each such timeline step: `2027-03-01 Wypowiedzenie umowy z biurem (od 1.03): aplikacja > Kontrola`.
- A step due tomorrow, today or late gets `TOMORROW`, `TODAY` or `LATE`, so the note is urgent.
- It also looks in Gmail for the month's `JPK` file from your accountant, so you need not open the app to find out.
- The note says when the file is here, when a `UPO` waits to go back to the accountant, and, from the day before the last one, that the file has not come yet.
- The server also looks for that file each 15 minutes (`apps/server/src/jpk-watch.ts`).
- When it comes, the PC shows a note at once (`notify-send`), and the line goes first in the day's note, so the phone shows it at its next check.
- It keeps the lines in `~/.local/share/ksiegowosc/plan/note.txt`; `remind` adds them to the note (`toolNotes`).
- With nothing to do, the file goes.
- The spis, the ryczałt, the `PIT-11` and the `PIT-36` have their own notes in `remind.ts`, which know more, so this skips them.
- A new step on the timeline comes in the note by itself, with no new code.

## The calendar app shows what to do

- The phone app hands each step of `Kontrola`'s timeline that has days to the owner's own calendar app ([`google-calendar-client`](https://github.com/kuhyx/google-calendar-client)), as a one-day event on the first day you can act on it (the spis of `31.12–5.01` on 31.12); the whole span is the first line of its text.
- A tax or ZUS day stays on its last day. Its text says from when you can do it: `Od 1.01.2027.` (`firstDay`). The owner's task list sorts by that day.
- It hands over each ZUS, PIT and VAT day not paid too, on its day.
- The second line of the text says how long it takes, at worst: `Zajmie 15 min.` The owner's task list plans a day by it. A step has its time from the server (`minutes`, 15 when the step gives none); a tax or ZUS day has it from `lib/phone_calendar.dart`. An event that waits has no such line.
- A yearly `PIT` with no step in `Kontrola` names 3 steps of 15 minutes in its text (`- 15 min: …`).
- Work longer than 15 minutes is cut into steps, each with its own key `Zrobione`: `PIT-36` (`docs/year-end.md`) and the clean up after the provider (`docs/test-month.md`).
- A duty that has a step of its own (`PIT-11`, `PIT-36`, the form of taxation) is there once, as the step. Once the step is done, it is not there at all.
- Such an event says `Zapłać` only with a sum to pay; a `JPK` with 0 zł says `Wyślij`.
- While the accountant's `JPK` file has not come, there is nothing to do: the event says `Czeka na plik JPK z biura`.
- A `JPK` file of your own in Dokumenty firmy counts as well: then the event says `Wyślij`.
- It goes through the package `calendar_handoff` (`lib/phone_calendar.dart`), without a tap or a question.
- An app that embeds this one can open the very thing behind an event: it gives the event's key to `AuthGate(todo:)`. A tax day opens its steps, a step of `Kontrola` opens its card, and a key that is gone opens the list.
- No other calendar gets them; the calendar app keeps them in step with your Google account itself.
- The app hands them over again each time it loads the books.
- With the app shut, the check of each 3 hours does it too, right after the note (`CalendarCheck.kt`).
- An update of the app runs this check at once (`UpdatedReceiver` in `Notes.kt`).
- It asks `GET /api/note/calendar` with the phone's key: what is due, and the timeline.
- Then it runs the app's own code for the events (`calendarJob` in `lib/phone_calendar.dart`) with no screen.
- The calendar app brings them to Google right after that, also with no screen. The check waits a minute at most, then tells the server how it went (`GET /api/note/calendar/sent`). The server only logs it: `phone calendar to Google: ran 1, signedIn 1, waiting 0, left 0, notices 0` means that Google has them all.
- So both ways write the same events, and none comes twice.
- A step you did, or a duty you paid, goes out; a new one comes in; a changed day moves.
- With no calendar app on the phone, or one signed with another key, no event is written.
- You sign out of the app: the app takes its events out, and the check leaves the calendar empty.
- Versions before 0.1.4 wrote into the phone's Google calendar themselves, with a last line `ksiegowosc-id: ...`. Once the calendar app has the events, `PhoneCalendar.kt` takes those old ones out.
- The PC sends nothing to a calendar: only the phone does.

## The PC keeps the note

- `remind` puts the title, the text and an urgent mark into a note.
- It keeps the note in `~/.local/share/ksiegowosc/note.json` (mode 0600).
- Each note gets a tag made from its day and its text.
- With no lines due, `remind` keeps the last note as it was.
- The server hands the note out at `GET /api/note`.

## The phone gets a key once

- After you sign in, the app asks Android for the right to show notes.
- The app keeps the server's name where no other app can read it.
- The first time, the app asks the server for a key: `POST /api/note/phone`.
- Like each `/api` call, this one needs the passkey session.
- The server keeps the hash of each key in `~/.local/share/ksiegowosc/phones.json` (mode 0600).
- The server keeps the 5 last keys, one for each phone or new install.
- The key can read the note and the list for the calendar (what is due, and the timeline), and no other data. With it the phone also says how its calendar got on with Google.
- The web app on the PC needs no key.

## The phone gets the note

- Android's WorkManager runs our check (`NoteCheck` in `Notes.kt`).
- It runs each 3 hours when the phone has a network.
- Android may run it a bit later to save charge.
- The app runs one more check each time it starts.
- It does this when you have shut the app, too.
- Android keeps the check on after the phone starts again.
- The check calls `GET /api/note` with the key.
- The check shows a note with a new tag.
- It skips a note it showed before.
- Android puts an urgent note in the `Pilne terminy` group, the rest in `Terminy`.
- A new note takes the place of the last one.
- You tap the note, and the app comes up.
- A note may hold a key, but no note has one now (docs/spis-one-tap.md).
- The key works only on the unlocked phone, and calls a path under `/api/note/act/` with the phone's key.
- The note then shows what the server said; if it failed, the key stays.
- With notes turned off, the check shows nothing and tries again next time.
- With no network or a server error, Android runs the check again later.
- The server may not know the key, if you wiped `phones.json`.
- Then the app drops the key.
- It gets a new key at your next sign-in.

## The app holds these parts

- The app holds WorkManager (`androidx.work:work-runtime`).
- WorkManager is free code, and it needs nothing from Google Play.
- The APK holds no Firebase and no Google Play code.

## You test it by hand

```sh
bun tools/provider-export/src/cli.ts note-test   # it keeps a test note with a new tag
```

- The phone shows the test note at its next check, in 3 hours at most.
- To see it at once, you start the app.

- The phone must have signed in once, so it holds a key.
- The tests use a fake server, so no test needs a phone.
