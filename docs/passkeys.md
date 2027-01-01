# Passkeys guard the app

## A passkey guards each path

- Each path in `/api` needs you to sign in, but `/api/auth` does not.
- The app has the name `http://localhost:8787`.
- A passkey needs a name, and `127.0.0.1` has none.
- The first time, you click `Utwórz passkey na tym komputerze`.
- Just this PC can add the first passkey.
- A call through a reverse proxy can not add it.
- To add the phone, you sign in on the PC and click `Dodaj urządzenie`.
- The PC then shows a code, good for 10 minutes and one use.
- You type the code on the phone.
- Then the phone makes its own passkey.
- It works the other way too: the phone makes a code, and the PC types it.
- So a PC with no passkey shows just the way to get that code.
- Five wrong tries end the code.
- The server keeps the public keys in `~/.config/ksiegowosc/passkeys.json`.
- That file gives a thief no way in.
- A sign in lasts 7 days.
- A stop and a start of the server do not end your sign in.
- The server keeps each sign in in `~/.config/ksiegowosc/sessions.json`, which just you can read.
- That file holds a hash of each `cookie`, not the `cookie`.
- So that file does not let a thief in.
- The phone keeps its `cookie` in its own app space (`Session.kt`).
- So a new start of the app does not end your sign in.
- Android leaves that space out of its backup.
- `auth.test.ts` plays a phone with a key made in code.

## The Android app needs a passkey too

- The app needs Android 14 or a later one.
- There, Android's own `Credential Manager` gives out passkeys.
- So the app needs no part of Google Play services for them.
- The phone keeps the passkey in its passkey app.
- You can use `KeePassDX` (free) or `Google Password Manager` for it.
- You pick it in the Android list of passwords and passkeys.
- Android checks your thumb at each sign in.
- The app calls Android's `Credential Manager` (`MainActivity.kt`).
- Android lets the app use the passkey of the web name.
- But first the web name must trust the app.
- So the server shows `/.well-known/assetlinks.json` on that name.
- The file names the app and the `SHA-256` of the key that signs it.
- The file may name more than one app, if one app holds this one as a part.
- `apps/app/android/key.properties` tells the build where the key is.
- Git does not keep that file.
- A build with some other key can not get a passkey.
- The server trusts the app's key just on the web name.
- It does not trust it on `localhost`.
- The app has no browser code.
- So it sends the `Origin` line and keeps the `cookie` by its own code.
- `auth-sessions.test.ts` checks that a sign in lasts past a stop of the server.
- `auth-android.test.ts` plays the app with a key made in code.

## The PC can use the Google list of passkeys too

- That needs Google Chrome signed in to Google.
- `ungoogled-chromium` has no Google sign in.
- `./run.sh` picks Google Chrome first if you install it.
- Or the PC can show a `QR` code.
- Then the phone gives the PC its passkey.
