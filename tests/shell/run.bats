# run.sh: installs what is missing, builds the page when stale, starts the server, opens the app.
# Every outside program is a stub; the repo layout is a temp copy (KSIEGOWOSC_REPO).
load helpers

tools() { local t; for t in xmllint qrencode zbarimg pdftotext chromium xdg-open age zstd rclone fvm bun; do stub "$t"; done; }
built() { mkdir -p "$KSIEGOWOSC_REPO/apps/app/build/web"; touch "$KSIEGOWOSC_REPO/apps/app/build/web/main.dart.js"; }

@test "a bare PC: installs the tools, fvm and bun, then builds the page and serves it" {
  fake_repo
  stub sudo '[[ $* == *" bun" ]] && exit 1; exit 0'   # pacman has no bun here: the installer runs
  stub curl '[[ $* == *bun.sh/install* ]] && echo "echo bun-installer-ran"; exit 0'
  stub bun "" "$HOME/.bun/bin"   # what the bun installer leaves behind
  stub fvm "" "$T/aur"
  stub yay "ln -s '$T/aur/fvm' '$BIN/fvm'"
  stub systemctl 'exit 3'
  stub sleep
  sut "$ROOT/run.sh"
  [ "$status" -eq 0 ]   # the server is gone; the exit trap's kill may fail, the run still ends well
  has "installing: libxml2 qrencode zbar poppler chromium xdg-utils age zstd rclone"
  called "sudo pacman -S --needed --noconfirm libxml2 qrencode zbar poppler chromium xdg-utils age zstd rclone"
  called "yay -S --needed --noconfirm fvm"
  called "sudo pacman -S --needed --noconfirm bun"
  has "bun-installer-ran"
  called "bun install"
  [ "$(readlink "$HOME/.local/bin/ksiegowosc")" = "$KSIEGOWOSC_REPO/ksiegowosc" ]
  called "bun tools/provider-export/src/cli.ts remind-install"
  called "fvm install --skip-pub-get"
  has "building the page"
  called "fvm flutter build web --release --no-web-resources-cdn"
  called "systemctl --user is-active --quiet ksiegowosc-server.service"
  called "bun apps/server/src/main.ts"
  called "curl -sf http://localhost:8787/api/auth/status"
  has "open http://localhost:8787"   # no browser and no xdg-open: it prints the address
  has "running; Ctrl+C stops it"
  not_called "bun tools/backup"
}

@test "all there, page fresh, server a service: restarts it and opens a Chrome-family window" {
  fake_repo
  built
  tools
  stub google-chrome-stable
  stub systemctl
  stub sleep
  stub curl '[[ $CALL -gt 2 ]]'   # the server answers on the third try
  mkdir -p "$HOME/.local/bin"
  touch "$T/old"
  ln -s "$T/old" "$HOME/.local/bin/ksiegowosc"
  sut "$ROOT/run.sh"
  [ "$status" -eq 0 ]   # the server is gone; the exit trap's kill may fail, the run still ends well
  not_called "sudo"
  not_called "yay"
  [ "$(readlink "$HOME/.local/bin/ksiegowosc")" = "$T/old" ]
  [[ "$output" != *"building the page"* ]]
  not_called "fvm flutter"
  called "systemctl --user restart ksiegowosc-server.service"
  called "sleep infinity"
  called "sleep 0.2"
  [ "$(grep -c '^curl ' "$STUB_LOG")" -eq 3 ]
  not_called "bun apps/server"
  # chromium (from tools) comes before google-chrome-stable; helium-browser is not on this PATH
  called "chromium --app=http://localhost:8787 --user-data-dir=$HOME/.local/share/ksiegowosc/chrome-profile --class=ksiegowosc --no-first-run --disable-extensions"
  not_called "google-chrome-stable"
  [ -d "$HOME/.local/share/ksiegowosc/chrome-profile" ]
  has "the window went to chromium, already open for the app"
}

@test "a browser that fails at once is skipped; none left: xdg-open" {
  fake_repo
  built
  tools
  stub helium-browser 'exit 127'   # a wrapper with no browser behind it
  stub chromium 'exit 1'
  stub systemctl 'exit 3'
  stub curl
  sut "$ROOT/run.sh"
  [ "$status" -eq 0 ]
  has "helium-browser did not start (exit 127)"
  has "chromium did not start (exit 1)"
  [[ "$output" != *"already open"* ]]
  called "xdg-open http://localhost:8787"
  has "running; Ctrl+C stops it"
}

@test "code newer than the build: rebuilds; KSIEGOWOSC_BROWSER picks the browser" {
  fake_repo
  built
  touch -d '2000-01-01' "$KSIEGOWOSC_REPO/apps/app/build/web/main.dart.js"
  tools
  stub google-chrome-stable
  stub mybrowser 'exit 1'
  stub systemctl 'exit 3'
  stub curl
  export KSIEGOWOSC_BROWSER="$BIN/mybrowser"
  mkdir -p "$HOME/.local/bin"
  ln -s "$T/removed-repo/ksiegowosc" "$HOME/.local/bin/ksiegowosc"   # a link to a repo copy that is gone
  sut "$ROOT/run.sh"
  [ "$(readlink "$HOME/.local/bin/ksiegowosc")" = "$KSIEGOWOSC_REPO/ksiegowosc" ]
  [ "$status" -eq 0 ]   # the server is gone; the exit trap's kill may fail, the run still ends well
  called "fvm flutter build web --release --no-web-resources-cdn"
  called "mybrowser --app=http://localhost:8787 --user-data-dir=$HOME/.local/share/ksiegowosc/chrome-profile --class=ksiegowosc --no-first-run --disable-extensions"
  not_called "google-chrome-stable"
}

# A terminal on stdin (through `script`) and no books yet: run.sh offers the restore.
on_tty() { PATH="$BIN" "$(command -v script)" -qec "$ROOT/run.sh" /dev/null || true; }

@test "a terminal and no books: yes runs the restore, a failed restore says how to retry" {
  fake_repo
  built
  tools
  stub bun '[[ $1 == tools/backup/src/cli.ts ]] && exit 1; exit 0'
  stub systemctl 'exit 3'
  stub curl
  output="$(on_tty <<<"y")"
  called "bun tools/backup/src/cli.ts restore"
  has "the restore stopped; run it again with: ksiegowosc backup restore"
}

@test "a terminal and no books: no skips the restore; with books it does not ask" {
  fake_repo
  built
  tools
  stub systemctl 'exit 3'
  stub curl
  output="$(on_tty <<<"n")"
  has "Bring them back from your backup now?"
  not_called "bun tools/backup"
  mkdir -p "$HOME/.local/share/ksiegowosc/provider"
  touch "$HOME/.local/share/ksiegowosc/provider/x.json"
  output="$(on_tty <<<"y")"
  [[ "$output" != *"Bring them back"* ]]
  not_called "bun tools/backup"
}
