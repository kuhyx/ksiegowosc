# build_site_app.sh: the browser build for strangers; bun, fvm and python3 are stubs.
load helpers

ready() {
  export SITE_OUT="$T/site"
  stub bun '[[ $1 == */build.ts ]] && mkdir -p "$2"; exit 0'
  stub fvm 'mkdir -p "$SITE_OUT"; : >"$SITE_OUT/flutter.js.map"'
  stub python3
  stub cp
}

@test "builds the page for the site path, bundles the server into it and patches the page" {
  ready
  sut "$ROOT/scripts/build_site_app.sh"
  [ "$status" -eq 0 ]
  [ ! -e "$SITE_OUT/flutter.js.map" ]
  called "bun install --frozen-lockfile"
  called "fvm flutter build web --release --csp --no-web-resources-cdn --no-source-maps --no-wasm-dry-run --base-href /apps/ksiegowosc/ --dart-define=SITE_APP=true -o $SITE_OUT"
  called "bun apps/server/site/build.ts $SITE_OUT"
  called "python3 apps/server/site/page.py $SITE_OUT/index.html"
}
