#!/usr/bin/env bash
# The demo app (docs/demo.md): the real app and server on made-up books, for Claude to try every screen before a
# release. Not for you: its name and icon say DEBUG ONLY, and it never goes on a real phone.
#   ./demo.sh          builds the demo page and APK (its own package, beside the real app); installs the APK only on an
#                      Android emulator on adb, with `adb reverse`, so its localhost:8788 is this PC; then runs the server
#   ./demo.sh server   the demo server only: http://localhost:8788 in a browser on this PC
# The server keeps its books in a temp HOME and reaches no network; Ctrl-C stops it and removes them.
set -euo pipefail
cd "${KSIEGOWOSC_REPO:-$(dirname "$0")}"   # KSIEGOWOSC_REPO: only the tests set it (tests/shell)
port=8788
url="http://localhost:$port"
apk=apps/app/build/demo/ksiegowosc-demo.apk

if [[ "${1:-}" != server ]]; then
  bun install
  pushd apps/app >/dev/null
  fvm install --skip-pub-get >/dev/null
  echo "building the demo page and APK (a few minutes)"
  fvm flutter build web --release --no-web-resources-cdn --dart-define=KSIEGOWOSC_DEMO=true --output build/web-demo
  # KSIEGOWOSC_DEMO=1: Gradle gives the APK the .demo package, its own name and plain HTTP to localhost.
  KSIEGOWOSC_DEMO=1 fvm flutter build apk --release --dart-define=KSIEGOWOSC_DEMO=true "--dart-define=KSIEGOWOSC_URL=$url"
  mkdir -p build/demo
  cp build/app/outputs/flutter-apk/app-release.apk build/demo/ksiegowosc-demo.apk
  popd >/dev/null
  # The first emulator adb sees; a real phone (a serial of its own) never gets the demo.
  emu=""
  if command -v adb >/dev/null; then
    emu="$(adb devices | sed -n '/^emulator-[0-9]*\tdevice$/{s/\t.*//p;q}')"
  fi
  if [[ -n "$emu" ]]; then
    adb -s "$emu" reverse "tcp:$port" "tcp:$port"
    adb -s "$emu" install -r "$apk"
    echo "installed DEBUG ONLY on $emu; open it and tap Zaloguj do wersji demo"
  else
    echo "no emulator on adb; the APK is $apk (for an emulator only, never a real phone)"
  fi
fi

echo "demo server on $url (made-up books; Ctrl-C stops it)"
exec bun apps/server/src/demo.ts
