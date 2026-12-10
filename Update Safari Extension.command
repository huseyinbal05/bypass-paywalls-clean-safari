#!/bin/bash
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
source_dir="$(mktemp -d "${TMPDIR:-/tmp}/bpc-safari-update.XXXXXXXX")"

finish() {
  local status=$?
  rm -rf "$source_dir"
  if (( status != 0 )); then
    printf '\nCould not complete the Safari extension update. See the message above.\n' >&2
    if [[ -t 0 ]]; then
      read -r -p 'Press Return to close. ' || true
    fi
  fi
  exit "$status"
}
trap finish EXIT

unset BPC_SIGNING_IDENTITY BPC_EXTENSION_SOURCE

if ! /usr/bin/xcrun --find safari-web-extension-packager >/dev/null 2>&1 \
    && ! /usr/bin/xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  printf 'Install Xcode and select it for command-line builds, then try again.\n' >&2
  exit 1
fi

printf 'Getting the latest Safari extension source from origin/main…\n'
upstream=refs/remotes/origin/main
/usr/bin/git -C "$root" fetch --no-tags origin "+refs/heads/main:$upstream"

if /usr/bin/git -C "$root" ls-tree -r "$upstream" -- Extension | /usr/bin/grep -E '^(120000|160000) ' >/dev/null; then
  printf 'The fetched extension contains a symbolic link or submodule.\n' >&2
  exit 1
fi

/usr/bin/git -C "$root" archive "$upstream" Extension | /usr/bin/tar -xf - -C "$source_dir"

printf '\nBuilding and installing the Safari extension…\n'
BPC_EXTENSION_SOURCE="$source_dir/Extension" "$root/script/build_and_run.sh" --install
