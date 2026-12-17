#!/usr/bin/env bash
# Installs what the app needs, builds the Flutter page, starts the server, and opens the app in a Chrome window.
# The server listens on 127.0.0.1 only and serves the page itself. Closing the window (or Ctrl+C) stops the server,
# unless phone.sh made it a service for the phone: then it keeps running.
set -euo pipefail
cd "${KSIEGOWOSC_REPO:-$(dirname "$0")}"   # KSIEGOWOSC_REPO: only the tests set it (tests/shell)

# System tools (Arch): xmllint for the schema checks, qrencode/zbar/poppler/chromium for invoice PDFs,
# fvm for the pinned Flutter (apps/app/.fvmrc); age, zstd and rclone for the backups.
need=()
for t in xmllint:libxml2 qrencode:qrencode zbarimg:zbar pdftotext:poppler chromium:chromium xdg-open:xdg-utils \
  age:age zstd:zstd rclone:rclone; do
  command -v "${t%%:*}" >/dev/null || need+=("${t#*:}")
done
if ((${#need[@]})); then
  echo "installing: ${need[*]}"
  sudo pacman -S --needed --noconfirm "${need[@]}"
fi
if ! command -v fvm >/dev/null; then
  echo "installing fvm (AUR)"
  yay -S --needed --noconfirm fvm
fi

if ! command -v bun >/dev/null; then
  echo "installing bun"
  sudo pacman -S --needed --noconfirm bun || curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
fi

bun install
# The `ksiegowosc` command on the path (a link to the file in this repo).
mkdir -p "$HOME/.local/bin"
# -f replaces a link left pointing at a removed copy of the repo (-e is false for it).
[[ -e "$HOME/.local/bin/ksiegowosc" ]] || ln -sfn "$PWD/ksiegowosc" "$HOME/.local/bin/ksiegowosc"

# A new PC (no books here yet): bring them back from the backup. You paste the restore line from your
# password manager; the newest pack comes from a USB disk, ~/Downloads (a copy from the phone) or Google Drive.
if [[ -t 0 ]] && [[ -z "$(ls -A "$HOME/.local/share/ksiegowosc/provider" 2>/dev/null)" ]]; then
  read -rp "No books on this PC yet. Bring them back from your backup now? [Y/n] " a
  if [[ ! "$a" =~ ^[nN] ]]; then
    bun tools/backup/src/cli.ts restore || echo "the restore stopped; run it again with: ksiegowosc backup restore"
  fi
fi
bun tools/provider-export/src/cli.ts remind-install || true   # daily 09:00 desktop note

# The page: rebuilt only when its code changed since the last build.
pushd apps/app >/dev/null
fvm install --skip-pub-get >/dev/null
if [[ ! -f build/web/main.dart.js ]] || [[ -n "$(find lib web pubspec.yaml pubspec.lock -newer build/web/main.dart.js -print -quit)" ]]; then
  echo "building the page (Flutter web, about a minute)"
  fvm flutter build web --release --no-web-resources-cdn
fi
popd >/dev/null

PORT=8787
URL="http://localhost:$PORT"   # a name, not 127.0.0.1: passkeys need one
if systemctl --user is-active --quiet ksiegowosc-server.service; then
  # phone.sh made the server a service (for the phone): use it, restarted so it serves the page just built.
  systemctl --user restart ksiegowosc-server.service
  sleep infinity &   # stands in for the server below; the service keeps running after the window closes
  server=$!
else
  bun apps/server/src/main.ts &
  server=$!
fi
trap 'kill $server 2>/dev/null || true' EXIT INT TERM   # a server already gone is no error
for _ in $(seq 50); do
  curl -sf "$URL/api/auth/status" >/dev/null && break
  sleep 0.2
done

# A Chrome-family browser in app mode, with its own profile so it keeps the session apart from your main browser.
# A name on the PATH may be a wrapper with no browser behind it: a browser that fails at once is skipped.
profile="$HOME/.local/share/ksiegowosc/chrome-profile"
opened=""
for b in ${KSIEGOWOSC_BROWSER:-helium-browser chromium google-chrome-stable thorium-browser brave}; do
  command -v "$b" >/dev/null || continue
  mkdir -p "$profile"
  echo "opening the app in $b; close its window or press Ctrl+C to stop"
  start=$SECONDS
  rc=0
  "$b" --app="$URL" --user-data-dir="$profile" --class=ksiegowosc --no-first-run --disable-extensions \
    >/dev/null 2>&1 || rc=$?
  if ((SECONDS - start < 5)); then
    # A quick failure: this browser did not start. A quick success: the window went to the app's own
    # browser, already running on that profile, so the server stays up.
    if ((rc != 0)); then
      echo "$b did not start (exit $rc)"
      continue
    fi
    echo "the window went to $b, already open for the app; Ctrl+C stops the server"
    wait $server
  fi
  opened=1
  break
done
if [[ -z $opened ]]; then
  xdg-open "$URL" >/dev/null 2>&1 || echo "open $URL"
  echo "running; Ctrl+C stops it"
  wait $server
fi
