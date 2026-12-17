# demo.sh: builds the demo page and APK, installs it on an emulator only (adb reverse), then runs the demo server;
# every outside program a stub.
load helpers

APK=apps/app/build/demo/ksiegowosc-demo.apk

ready() {
  fake_repo
  stub bun
  stub cp
  # fvm notes whether Gradle got KSIEGOWOSC_DEMO=1 (the .demo package) for each build
  stub fvm 'echo "  demo=${KSIEGOWOSC_DEMO:-}" >>"$STUB_LOG"'
}

@test "with an emulator on adb: builds both, keeps the APK apart, reverses the port, installs there, runs the server" {
  ready
  stub adb '[[ $1 == devices ]] && printf "List of devices attached\n23181PHONE\tdevice\nemulator-5554\tdevice\n"; exit 0'
  sut "$ROOT/demo.sh"
  [ "$status" -eq 0 ]
  called "bun install"
  called "fvm install --skip-pub-get"
  called "fvm flutter build web --release --no-web-resources-cdn --dart-define=KSIEGOWOSC_DEMO=true --output build/web-demo"
  called "fvm flutter build apk --release --dart-define=KSIEGOWOSC_DEMO=true --dart-define=KSIEGOWOSC_URL=http://localhost:8788"
  grep -A1 -xF "fvm flutter build apk --release --dart-define=KSIEGOWOSC_DEMO=true --dart-define=KSIEGOWOSC_URL=http://localhost:8788" "$STUB_LOG" |
    grep -qxF "  demo=1"
  grep -A1 -xF "fvm flutter build web --release --no-web-resources-cdn --dart-define=KSIEGOWOSC_DEMO=true --output build/web-demo" "$STUB_LOG" |
    grep -qxF "  demo="
  [ -d "$KSIEGOWOSC_REPO/apps/app/build/demo" ]
  called "cp build/app/outputs/flutter-apk/app-release.apk build/demo/ksiegowosc-demo.apk"
  called "adb -s emulator-5554 reverse tcp:8788 tcp:8788"
  called "adb -s emulator-5554 install -r $APK"
  not_called "adb -s 23181PHONE"
  has "installed DEBUG ONLY on emulator-5554"
  called "bun apps/server/src/demo.ts"
  has "demo server on http://localhost:8788"
}

@test "a real phone on adb, no emulator: nothing goes on the phone, still runs the server" {
  ready
  stub adb '[[ $1 == devices ]] && printf "List of devices attached\n23181PHONE\tdevice\n"; exit 0'
  sut "$ROOT/demo.sh"
  [ "$status" -eq 0 ]
  not_called "adb -s"
  has "no emulator on adb; the APK is $APK"
  called "bun apps/server/src/demo.ts"
}

@test "no adb at all: says where the APK is, still runs the server" {
  ready
  sut "$ROOT/demo.sh"
  [ "$status" -eq 0 ]
  has "no emulator on adb; the APK is $APK"
  called "bun apps/server/src/demo.ts"
}

@test "server: the demo server only, nothing built" {
  ready
  sut "$ROOT/demo.sh" server
  [ "$status" -eq 0 ]
  not_called "fvm"
  not_called "bun install"
  called "bun apps/server/src/demo.ts"
}
