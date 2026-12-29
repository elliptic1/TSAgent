#!/usr/bin/env bash
# Builds ship the names in brand.json. This makes or refreshes a renamed copy of this checkout's
# HEAD beside the main checkout (<main checkout>-brand), then runs the given command inside it.
# fork-build.sh and fork-build-android.sh call it on themselves, so the committed code keeps
# upstream's names and stays mergeable.
#
# Usage: scripts/brand/build-copy.sh [command [args...]]
# The copy's commit is generated: never merge or push it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source="$(git -C "$here" rev-parse --show-toplevel)"
main="$(dirname "$(git -C "$source" rev-parse --path-format=absolute --git-common-dir)")"
copy="${BRAND_BUILD_DIR:-$main-brand}"
if [ "$source" = "$copy" ]; then
  echo "brand: run this from a checkout, not from the renamed copy." >&2
  exit 1
fi
if [ -n "$(git -C "$source" status --porcelain --untracked-files=no)" ]; then
  echo "brand: commit your changes first. The renamed copy is built from HEAD, so they would be left out." >&2
  exit 1
fi
rev="$(git -C "$source" rev-parse HEAD)"

# One copy serves every checkout, so builds take turns. The command below replaces this shell and
# keeps its process id, so the lock lasts until the build ends; a dead holder's lock is taken over.
lock="$copy.lock"
waiting=false
until (set -o noclobber && echo $$ > "$lock") 2> /dev/null; do
  holder="$(cat "$lock" 2> /dev/null || true)"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2> /dev/null; then
    rm -f "$lock"
    continue
  fi
  [ "$waiting" = true ] || echo "brand: waiting for build ${holder:-?} to finish with $copy" >&2
  waiting=true
  sleep 10
done
trap 'rm -f "$lock"' EXIT

generated="brand: generated from $rev, never merge"
if [ ! -d "$copy" ] ||
  [ "$(git -C "$copy" log -1 --format=%s)" != "$generated" ] ||
  [ -n "$(git -C "$copy" status --porcelain --untracked-files=no)" ]; then
  if [ -d "$copy" ]; then
    git -C "$copy" checkout --quiet --force --detach "$rev"
    # A stopped run leaves files the copy never committed; ignored build output stays.
    git -C "$copy" clean --quiet -fd
  else
    git -C "$source" worktree add --quiet --detach "$copy" "$rev"
  fi
  (
    cd "$copy"
    vp i --frozen-lockfile -- --yes < /dev/null
    node "$here/brand.ts" apply
    node "$here/brand.ts" check
    git add -A
    git commit --quiet --no-verify -m "$generated"
  )
fi

# Sign-in and tunnel settings are not committed. brand.json's hostedAccount decides whether a build
# gets them: without them the apps hide the account, the tunnel and phone notifications.
for name in .env .env.local; do
  rm -f "$copy/$name"
  if [ "$(node -p "require('$here/brand.json').hostedAccount")" = true ]; then
    for from in "$source" "$main"; do
      if [ -f "$from/$name" ]; then
        cp "$from/$name" "$copy/$name"
        break
      fi
    done
  fi
done
echo "brand: build copy ready in $copy"
[ $# -gt 0 ] || exit 0
cd "$copy"
BRAND_SOURCE="$source" BRAND_COMMIT="$rev" exec "$@"
