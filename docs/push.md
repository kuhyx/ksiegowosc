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

## Every step of the timeline comes in the note

- Each step of `Kontrola`'s timeline comes in the note from its first day, each day, till it is done.
- Just before `remind`, the job runs `apps/server/src/plan-notes.ts`.
- It builds the server's app in its own process, never served, and asks it for `GET /api/plan`.
- It writes a line for each timeline step whose first day has come: `2027-03-01 Wypowiedzenie umowy z biurem (od 1.03): aplikacja > Kontrola`.
- A step due tomorrow, today or late gets `TOMORROW`, `TODAY` or `LATE`, so the note is urgent.
- It also looks in Gmail for the month's `JPK` file from your accountant, so you need not open the app to find out.
- The note says when the file is here, when a `UPO` waits to go back to the accountant, and, from the day before the last one, that the file has not come yet.
- The server also looks for that file each 15 minutes (`apps/server/src/jpk-watch.ts`).
- When it comes, the PC shows a note at once (`notify-send`), and the line goes first in the day's note, so the phone shows it at its next check.
- It keeps the lines in `~/.local/share/ksiegowosc/plan/note.txt`; `remind` adds them to the note (`toolNotes`).
- With nothing to do, the file goes.
- The spis, the ryczałt, the `PIT-11` and the `PIT-36` have their own notes in `remind.ts`, which know more, so this skips them.
- A new step on the timeline comes in the note by itself, with no new code.

## Google Calendar shows what to do

- The phone app puts each step of `Kontrola`'s timeline that has days in your Google calendar as a one-day event on the first day you can act on it (the spis of `31.12–5.01` on 31.12); the whole span is the first line of its text.
- It puts each ZUS, PIT and VAT day not paid there too, on its day.
- Such an event says `Zapłać` only with a sum to pay; a `JPK` with 0 zł says `Wyślij`.
- So each step shows in Google Calendar on the first day you can act on it.
- The app writes them into the calendar of the Google account on the phone, as any app adds an event.
- Android then sends them to Google, so you see them on the web and on each device too.
- The last line of each one reads `ksiegowosc-id: ...`: by it the app finds its own events again.
- The app writes them again each time it loads the books (`lib/phone_calendar.dart`, `PhoneCalendar.kt`).
- A step you did, or a duty you paid, goes out; a new one comes in; a changed day moves.
- An event you delete in Google Calendar comes back while the step is still to do.
- The first time, Android asks for the right to change calendars.
- With no Google account on the phone, the events go in a calendar `Księgowość: do zrobienia` on the phone only.
- You sign out of the app: the app takes its events out.
- The PC sends nothing to Google: only the phone does, with the account you set up on it.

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
- The key can read the note, and no other data.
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
