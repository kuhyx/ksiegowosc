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
- It writes a line for each timeline step whose first day has come: `2027-02-15 Wypowiedzenie umowy z biurem (od 15.02): aplikacja > Kontrola`.
- A step due tomorrow, today or late gets `TOMORROW`, `TODAY` or `LATE`, so the note is urgent.
- It keeps the lines in `~/.local/share/ksiegowosc/plan/note.txt`; `remind` adds them to the note (`toolNotes`).
- With nothing to do, the file goes.
- The spis, the ryczałt, the `PIT-11` and the `PIT-36` have their own notes in `remind.ts`, which know more, so this skips them.
- A new step on the timeline comes in the note by itself, with no new code.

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
