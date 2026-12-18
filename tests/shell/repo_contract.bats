# scripts/test_changed.sh and scripts/check_repo_contract.sh (the repo-contract gate's shims);
# bun, fvm and the shared gate are stubs.
load helpers

# A throwaway git repo (the cwd) with one commit; git, grep and sort are the real ones.
repo() {
  local t
  for t in git grep sort; do ln -sf "$(command -v "$t")" "$BIN/$t"; done
  R="$T/r"
  mkdir -p "$R/apps/app/lib" "$R/src"
  echo a >"$R/src/a.ts"
  echo b >"$R/apps/app/lib/b.dart"
  echo c >"$R/notes.txt"
  git -C "$R" init -q
  git -C "$R" add -A
  git -C "$R" -c user.name=t -c user.email=t@t commit -qm init
  cd "$R"
}

@test "test_changed: nothing changed, nothing runs" {
  repo
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 0 ]
  has "nothing to test"
  not_called bun
}

@test "test_changed: a TS change runs bun test, a Dart one flutter test in apps/app" {
  repo
  echo x >>src/a.ts
  echo y >>apps/app/lib/b.dart
  stub bun
  stub fvm 'echo "  in=$PWD" >>"$STUB_LOG"'
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 0 ]
  called "bun test"
  called "fvm flutter test --reporter=failures-only"
  called "  in=$R/apps/app"
}

@test "test_changed: a failing suite fails the run, the other still runs" {
  repo
  echo x >src/new.ts
  echo y >>apps/app/lib/b.dart
  stub bun 'exit 1'
  stub fvm
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 1 ]
  called "fvm flutter test --reporter=failures-only"
}

@test "test_changed: a failing flutter test fails the run" {
  repo
  echo y >>apps/app/lib/b.dart
  stub fvm 'exit 1'
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 1 ]
  not_called bun
}

@test "test_changed: a change no suite maps to says so" {
  repo
  echo x >>notes.txt
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 0 ]
  has "no tests map to the changed files"
}

@test "check_repo_contract: runs the shared gate with its arguments" {
  repo
  mkdir -p "$T/utils/scripts"
  stub check_repo_contract.sh "" "$T/utils/scripts"
  UTILS_ROOT="$T/utils" sut "$ROOT/scripts/check_repo_contract.sh" --repo .
  [ "$status" -eq 0 ]
  called "check_repo_contract.sh --repo ."
}

@test "check_repo_contract: no shared gate, exit 1 with where to get it" {
  repo
  UTILS_ROOT="$T/none" sut "$ROOT/scripts/check_repo_contract.sh"
  [ "$status" -eq 1 ]
  has "shared repo-contract gate not found"
}
