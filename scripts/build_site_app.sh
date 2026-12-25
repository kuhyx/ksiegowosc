#!/usr/bin/env bash
# The browser build for strangers (utils site_app/publish.py): the Flutter page plus the server bundled to run in it
# (apps/server/site). Output in apps/app/build/site; the normal build is untouched.
set -euo pipefail
cd "$(dirname "$0")/.."
base="${SITE_BASE:-/apps/ksiegowosc/}"
bun install --frozen-lockfile
out="${SITE_OUT:-$PWD/apps/app/build/site}"
rm -rf "$out"
cd apps/app
fvm install --skip-pub-get >/dev/null
fvm flutter pub get
flags=(--release --csp --no-web-resources-cdn --no-source-maps --no-wasm-dry-run)
fvm flutter build web "${flags[@]}" --base-href "$base" --dart-define=SITE_APP=true -o "$out"
cd ../..
# Flutter copies its own flutter.js.map next to the engine; no map goes out.
find "$out" -name '*.map' -delete
bun apps/server/site/build.ts "$out"
# The looks: the shared library's one file, from the tag package.json pins.
cp node_modules/@kuhyx/web-ui/web_ui/dist/ui.css apps/server/site/site.css "$out/"
python3 apps/server/site/page.py "$out/index.html"
