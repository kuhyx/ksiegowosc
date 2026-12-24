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
  called "bun test --pass-with-no-tests --changed=HEAD"
  called "fvm flutter test --reporter=failures-only"
  called "  in=$R/apps/app"
}

@test "test_changed: a changed lock file runs every bun test" {
  repo
  echo x >bun.lock
  stub bun 'exit 1'
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 1 ]
  called "bun test"
}

@test "test_changed: a changed shell test runs on its own, a deleted one does not" {
  repo
  mkdir -p tests/shell
  echo x >tests/shell/old.bats
  git add -A
  git -c user.name=t -c user.email=t@t commit -qm old
  rm tests/shell/old.bats
  echo x >tests/shell/new.bats
  stub bats 'exit 1'
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 1 ]
  called "bats tests/shell/new.bats"
}

@test "test_changed: against a base commit, and no flutter test in a git hook" {
  repo
  echo x >>src/a.ts
  echo y >>apps/app/lib/b.dart
  git -c user.name=t -c user.email=t@t commit -qam change
  stub bun
  stub fvm
  export TEST_CHANGED_BASE=HEAD~1 GATE_CAP_END=9
  sut "$ROOT/scripts/test_changed.sh"
  [ "$status" -eq 0 ]
  called "bun test --pass-with-no-tests --changed=HEAD~1"
  not_called fvm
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
