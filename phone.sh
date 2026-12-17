#!/usr/bin/env bash
# One-time setup for the Android app (docs/app.md, "The phone"):
#   1. the server runs all the time as a systemd user service (still on 127.0.0.1 only);
#   2. Caddy on this PC publishes it as https://ksiegowosc.kuhy.duckdns.org (router port 443, like bot.kuhy...);
#   3. builds the APK signed with the shared release key and installs it on the phone over adb if one is plugged in.
# Nothing is installed on the phone except the app. Safe to run again (after a code change, for example).
#   ./phone.sh code   prints a new one-time code for the phone
set -euo pipefail
cd "${KSIEGOWOSC_REPO:-$(dirname "$0")}"   # KSIEGOWOSC_REPO: only the tests set it (tests/shell)
repo="$PWD"
name=ksiegowosc
public="https://$name.kuhy.duckdns.org"
publish="${PUBLISH_CADDY_SITE:-$HOME/src/testsAndMisc/linux_configuration/features/publish_caddy_site.sh}"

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

[[ -f apps/app/android/key.properties ]] || {
  echo "apps/app/android/key.properties is missing: the app must be signed with the release key, or Android" >&2
  echo "will not let it use passkeys for $public (the server's assetlinks.json names that key)." >&2
  exit 1
}
[[ -x "$publish" ]] || { echo "no $publish (the Caddy helper)" >&2; exit 1; }

bun install
pushd apps/app >/dev/null
fvm install --skip-pub-get >/dev/null
echo "building the page and the APK (a few minutes)"
fvm flutter build web --release --no-web-resources-cdn
fvm flutter build apk --release
popd >/dev/null

# 1. The server as a service. Linger keeps user services running without a login session.
unit="$HOME/.config/systemd/user/$name-server.service"
mkdir -p "$(dirname "$unit")"
cat >"$unit" <<EOF
[Unit]
Description=ksiegowosc: the app's server on 127.0.0.1:8787 (Caddy publishes it for the phone)

[Service]
WorkingDirectory=$repo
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
  echo "$public does not answer yet; check: docker logs gitea-caddy" >&2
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
