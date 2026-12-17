# The `ksiegowosc` command: each word goes to its tool (bun is a stub).
load helpers

@test "each tool word runs its cli with the rest of the words" {
  stub bun
  local w
  for w in "backup tools/backup/src/cli.ts" "bank tools/bank/src/cli.ts" \
    "pesel tools/provider-export/src/pesel-cli.ts" "pit-income tools/provider-export/src/pit-income-cli.ts" "pit11 tools/provider-export/src/pit11-cli.ts" \
    "health-cap tools/provider-export/src/health-cap-cli.ts" "simulate tools/provider-export/src/simulate-cli.ts" \
    "month tools/provider-export/src/month-cli.ts" "law tools/legal-rag/src/cli.ts" "go-live tools/golive/src/cli.ts" \
    "ksef tools/golive/src/ksef-cli.ts"; do
    sut "$ROOT/ksiegowosc" ${w%% *} a "b c"
    [ "$status" -eq 0 ]
    called "bun ${w#* } a b c"
  done
}

@test "any other word goes to the provider cli, word included" {
  stub bun 'exit 3'
  sut "$ROOT/ksiegowosc" due 2026-12
  [ "$status" -eq 3 ]
  called "bun tools/provider-export/src/cli.ts due 2026-12"
}

@test "no word, help, -h and --help print the help" {
  stub bun
  local w
  for w in "" help -h --help; do
    sut "$ROOT/ksiegowosc" $w
    [ "$status" -eq 0 ]
    has "ksiegowosc phone-code         a one-time code to add the phone's passkey"
  done
  [ ! -s "$STUB_LOG" ]
}

@test "a link to the command (as in ~/.local/bin) still finds the repo" {
  stub bun
  ln -s "$ROOT/ksiegowosc" "$T/ks"
  sut "$T/ks" bank sums
  called "bun tools/bank/src/cli.ts sums"
}

@test "phone-code and phone run phone.sh; run runs run.sh" {
  stub curl 'echo "{\"code\":\"424242\"}"'
  sut "$ROOT/ksiegowosc" phone-code
  [ "$status" -eq 0 ]
  has "code for the phone: 424242"
  sut "$ROOT/ksiegowosc" phone code
  has "code for the phone: 424242"
  # run.sh with every tool there; its `bun install` fails, so it stops right after.
  local t
  for t in xmllint qrencode zbarimg pdftotext chromium xdg-open age zstd rclone fvm; do stub "$t"; done
  stub bun 'exit 7'
  sut "$ROOT/ksiegowosc" run
  [ "$status" -eq 7 ]
  called "bun install"
}
