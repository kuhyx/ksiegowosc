# phone.sh: the code for the phone, and the one-time setup (service, Caddy, APK) with every outside program a stub.
load helpers

PUBLIC=https://books.example.com
APK=apps/app/build/app/outputs/flutter-apk/app-release.apk

# curl: the code endpoint answers with $CODE_REPLY; the public address answers from call $UP on.
curl_body='if [[ $* == *api/auth/code* ]]; then echo "$CODE_REPLY"; else [[ $CALL -ge ${UP:-1} ]]; fi'

ready() {   # a layout with the release key, a Caddy helper and the build tools
  fake_repo
  touch "$KSIEGOWOSC_REPO/apps/app/android/key.properties"
  export KSIEGOWOSC_PUBLIC_HOST=books.example.com PUBLISH_CADDY_SITE="$T/publish"
  stub publish "" "$T"
  stub bun
  stub fvm
  stub systemctl
  stub sleep
  stub curl "$curl_body"
  export CODE_REPLY='{"code":"123456","expires":1}'
}

@test "code: prints the code the server gives this PC" {
  stub curl "$curl_body"
  export CODE_REPLY='{"code":"987654","expires":1}'
  sut "$ROOT/phone.sh" code
  [ "$status" -eq 0 ]
  [ "$output" = "code for the phone: 987654 (10 minutes, one use)" ]
  called "curl -s -X POST -H Origin: http://localhost:8787 -H Content-Type: application/json -d {} http://localhost:8787/api/auth/code"
}

@test "code: no code once a passkey exists" {
  stub curl "$curl_body"
  export CODE_REPLY='{"error":"signed out"}'
  sut "$ROOT/phone.sh" code
  [ "$status" -eq 0 ]
  has "no code: a passkey exists"
}

@test "setup stops without the public host, the release key, or the Caddy helper" {
  fake_repo
  stub bun
  sut "$ROOT/phone.sh"
  [ "$status" -eq 1 ]
  has "set KSIEGOWOSC_PUBLIC_HOST"
  export KSIEGOWOSC_PUBLIC_HOST=books.example.com
  sut "$ROOT/phone.sh"
  [ "$status" -eq 1 ]
  has "apps/app/android/key.properties is missing"
  has "passkeys for $PUBLIC"
  touch "$KSIEGOWOSC_REPO/apps/app/android/key.properties"
  export PUBLISH_CADDY_SITE="$T/none"
  sut "$ROOT/phone.sh"
  [ "$status" -eq 1 ]
  has "set PUBLISH_CADDY_SITE to it (now: '$T/none')"
  unset PUBLISH_CADDY_SITE
  sut "$ROOT/phone.sh"
  [ "$status" -eq 1 ]
  has "set PUBLISH_CADDY_SITE to it (now: '')"
  [ ! -s "$STUB_LOG" ]
}

@test "setup with a phone on adb: builds, makes the service, publishes, installs, gives a code" {
  ready
  stub loginctl 'echo no'
  stub adb
  export UP=3
  sut "$ROOT/phone.sh"
  [ "$status" -eq 0 ]
  called "bun install"
  called "fvm install --skip-pub-get"
  called "fvm flutter build web --release --no-web-resources-cdn"
  called "fvm flutter build apk --release --dart-define=KSIEGOWOSC_URL=$PUBLIC"
  local unit="$HOME/.config/systemd/user/ksiegowosc-server.service"
  grep -qxF "WorkingDirectory=$KSIEGOWOSC_REPO" "$unit"
  grep -qxF "Environment=KSIEGOWOSC_PUBLIC_HOST=books.example.com" "$unit"
  grep -qxF "ExecStart=$BIN/bun apps/server/src/main.ts" "$unit"
  called "systemctl --user daemon-reload"
  called "systemctl --user enable ksiegowosc-server.service"
  called "systemctl --user restart ksiegowosc-server.service"
  called "loginctl show-user tester -p Linger --value"
  has "note: linger is off"
  called "publish ksiegowosc 8787"
  called "sleep 2"
  [ "$(grep -c "^curl -sf $PUBLIC/.well-known/assetlinks.json" "$STUB_LOG")" -eq 4 ]
  has "$PUBLIC answers"
  called "adb get-state"
  called "adb install -r $APK"
  has "installed. On the phone open"
  has "code for the phone: 123456"
}

@test "setup without a phone, linger on: says to install the APK by hand" {
  ready
  stub loginctl 'echo yes'
  stub adb '[[ $1 == get-state ]] && exit 1; exit 0'
  sut "$ROOT/phone.sh"
  [ "$status" -eq 0 ]
  [[ "$output" != *"linger is off"* ]]
  not_called "adb install"
  has "no phone on adb; install $APK by hand"
  # and with no adb at all
  rm "$BIN/adb"
  sut "$ROOT/phone.sh"
  has "no phone on adb"
}

@test "setup stops when the public address never answers" {
  ready
  stub loginctl 'echo yes'
  export UP=1000
  sut "$ROOT/phone.sh"
  [ "$status" -eq 1 ]
  [ "$(grep -c '^sleep 2$' "$STUB_LOG")" -eq 60 ]
  has "$PUBLIC does not answer yet; check the Caddy logs"
}
