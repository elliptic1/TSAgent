#!/usr/bin/env bash
# Offers a phone APK, and optionally the watch APK built with it, to this machine's T3 Code server.
# The phone downloads both and its update button installs them. fork-build-android.sh runs this.
#
# Usage: scripts/publish-app-build.sh <phone.apk> [watch.apk]
#        scripts/publish-app-build.sh --check   (only says whether this checkout may publish)
# T3CODE_APP_BUILDS_DIR overrides the server's folder.
set -euo pipefail
cd "$(dirname "$0")/.."
phone=$1 watch=${2:-}
if [[ "$(uname)" == Darwin ]]; then
  home="$HOME/.t3-fork"
else
  home="${T3CODE_HOME:-$HOME/.t3}"
fi
builds="${T3CODE_APP_BUILDS_DIR:-$home/userdata/app-builds}"
latest="$builds/latest.json"
# A build from the renamed copy (scripts/brand) names the commit it was generated from.
commit=${BRAND_COMMIT:-$(git rev-parse HEAD)}

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "Not published: commit your changes first, so the build can be traced and replaced." >&2
  exit 1
fi
# Phones take whichever build is newest, so one from a branch without the last build's work would
# silently remove that work from the installed app.
if [[ -f "$latest" ]]; then
  previous=$(sed -n 's/.*"commit":"\([0-9a-f]*\)".*/\1/p' "$latest")
  if [[ -n "$previous" ]] && ! git merge-base --is-ancestor "$previous" HEAD 2>/dev/null; then
    echo "Not published: this checkout lacks $previous, which the last published build has. Merge it, then rebuild." >&2
    exit 1
  fi
fi
[[ "$phone" != --check ]] || exit 0

mkdir -p "$builds"
id="$(date -u +%Y%m%dT%H%M%SZ)-${commit:0:10}"
cp "$phone" "$builds/phone-$id.apk"
watch_json=
if [[ -n "$watch" ]]; then
  aapt=$(ls -d "${ANDROID_HOME:?}"/build-tools/*/aapt2 | sort -V | tail -1)
  version=$("$aapt" dump badging "$watch" | sed -n "s/^package:.* versionCode='\([0-9]*\)'.*/\1/p")
  cp "$watch" "$builds/watch-$id.apk"
  watch_json=",\"watch\":{\"file\":\"watch-$id.apk\",\"version\":${version:?no versionCode in $watch}}"
fi
printf '{"id":"%s","commit":"%s","publishedAt":"%s","phone":"phone-%s.apk"%s}\n' \
  "$id" "$commit" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" "$id" "$watch_json" > "$latest.tmp"
mv "$latest.tmp" "$latest"
find "$builds" -maxdepth 1 -name '*.apk' ! -name "*-$id.apk" -delete
echo "Published $id. The phone and watch offer it as an update."
