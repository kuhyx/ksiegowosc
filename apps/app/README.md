# The app shows its screens with Flutter

- The PC and the phone run the same code.
- On the PC, a Chrome window shows the web build.
- `./run.sh` builds the page and shows it.
- On the phone, the Android build shows it.
- The server (`apps/server`) holds the data and the passkeys.
- The Android build takes the server's address from `--dart-define=KSIEGOWOSC_URL=https://...`.
  The default, `https://books.example.com`, is only an example.
- `docs/app.md` tells the rest.

## You test it with three commands

`.fvmrc` pins Flutter 3.50.2.

```sh
fvm flutter test
fvm flutter analyze
fvm flutter build web --release --no-web-resources-cdn
```
