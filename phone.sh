#!/usr/bin/env bash
# One-time setup for the Android app (docs/app.md, "The phone"):
#   1. the server runs all the time as a systemd user service (still on 127.0.0.1 only);
#   2. Caddy on this PC publishes it as https://$KSIEGOWOSC_PUBLIC_HOST (router port 443);
#   3. builds the APK signed with your release key and installs it on the phone over adb if one is plugged in.
# Nothing is installed on the phone except the app. Safe to run again (after a code change, for example).
# Needs env KSIEGOWOSC_PUBLIC_HOST (the public name, e.g. books.example.com) and PUBLISH_CADDY_SITE (a helper
# run as `helper NAME PORT` that publishes the port in Caddy under that name).
#   ./phone.sh code   prints a new one-time code for the phone
set -euo pipefail
cd "${KSIEGOWOSC_REPO:-$(dirname "$0")}"   # KSIEGOWOSC_REPO: only the tests set it (tests/shell)
repo="$PWD"
name=ksiegowosc
host="${KSIEGOWOSC_PUBLIC_HOST:-}"
public="https://$host"
publish="${PUBLISH_CADDY_SITE:-}"

# A one-time code for the phone (10 minutes). Without a session the server gives one only to this PC
# and only while no passkey exists, so the phone can be the first device.
code() {
  local r url=http://localhost:8787
  r="$(curl -s -X POST -H "Origin: $url" -H 'Content-Type: application/json' -d '{}' "$url/api/auth/code")"
  if [[ "$r" == *'"code"'* ]]; then
    r="${r#*\"code\":\"}"
    echo "code for the phone: ${r%%\"*} (10 minutes, one use)"
  else
    echo "no code: a passkey exists, so make one in the app (Dodaj urządzenie) after you sign in"
  fi
}
if [[ "${1:-}" == code ]]; then
  code
  exit
fi

[[ -n "$host" ]] || { echo "set KSIEGOWOSC_PUBLIC_HOST to the public name of this PC (e.g. books.example.com)" >&2; exit 1; }
[[ -f apps/app/android/key.properties ]] || {
  echo "apps/app/android/key.properties is missing: the app must be signed with the release key, or Android" >&2
  echo "will not let it use passkeys for $public (the server's assetlinks.json names that key)." >&2
  exit 1
}
[[ -x "$publish" ]] || { echo "no Caddy helper: set PUBLISH_CADDY_SITE to it (now: '$publish')" >&2; exit 1; }

bun install
pushd apps/app >/dev/null
fvm install --skip-pub-get >/dev/null
echo "building the page and the APK (a few minutes)"
fvm flutter build web --release --no-web-resources-cdn
fvm flutter build apk --release "--dart-define=KSIEGOWOSC_URL=$public"
popd >/dev/null

# 1. The server as a service. Linger keeps user services running without a login session.
unit="$HOME/.config/systemd/user/$name-server.service"
mkdir -p "$(dirname "$unit")"
cat >"$unit" <<EOF
[Unit]
Description=ksiegowosc: the app's server on 127.0.0.1:8787 (Caddy publishes it for the phone)

[Service]
WorkingDirectory=$repo
Environment=KSIEGOWOSC_PUBLIC_HOST=$host
ExecStart=$(command -v bun) apps/server/src/main.ts
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable "$name-server.service" >/dev/null
systemctl --user restart "$name-server.service"
[[ "$(loginctl show-user "$USER" -p Linger --value)" == yes ]] ||
  echo "note: linger is off, so the server stops when you log out (loginctl enable-linger $USER)"

# 2. Caddy (validates a copy first, then reloads the live edge).
"$publish" "$name" 8787

echo "waiting for $public (the first certificate can take a minute)"
for _ in $(seq 60); do
  curl -sf "$public/.well-known/assetlinks.json" >/dev/null && break
  sleep 2
done
curl -sf "$public/.well-known/assetlinks.json" >/dev/null || {
  echo "$public does not answer yet; check the Caddy logs" >&2
  exit 1
}
echo "$public answers"

# 3. The phone.
apk=apps/app/build/app/outputs/flutter-apk/app-release.apk
if command -v adb >/dev/null && adb get-state >/dev/null 2>&1; then
  adb install -r "$apk"
  echo "installed. On the phone open Księgowość, type the code under Kod, tap Dodaj passkey and confirm"
  echo "with your fingerprint. A new code: ./phone.sh code (or Dodaj urządzenie on a signed-in device)."
  code
else
  echo "no phone on adb; install $apk by hand"
fi
