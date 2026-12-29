#!/usr/bin/env bash
# Makes or refreshes the renamed build copy beside the main checkout (<checkout>-brand) at a commit
# (default HEAD), applies brand.json there and commits the result. The usual build scripts
# (fork-build.sh, fork-build-android.sh) then run inside the copy unchanged.
#
# The copy's commit is generated: never merge or push it. Rebuild it from a newer commit instead.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$(git -C "$here" rev-parse --show-toplevel)"
rev="$(git rev-parse "${1:-HEAD}^{commit}")"
main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
copy="${BRAND_BUILD_DIR:-$main-brand}"

if [ -d "$copy" ]; then
  git -C "$copy" checkout --quiet --force --detach "$rev"
else
  git worktree add --quiet --detach "$copy" "$rev"
fi
cd "$copy"
vp i --frozen-lockfile -- --yes < /dev/null
node "$here/brand.ts" apply
git add -A
git commit --quiet --no-verify -m "brand: generated from $rev, never merge"
node "$here/brand.ts" check
echo "brand: build copy ready in $copy"
