#!/bin/bash
set -euo pipefail

mode="apply"
wait_pid=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check)
      mode="check"
      shift
      ;;
    --apply)
      mode="apply"
      shift
      ;;
    --wait-pid)
      if [[ $# -lt 2 || ! "$2" =~ ^[0-9]+$ ]]; then
        printf 'ERROR:Invalid --wait-pid argument.\n' >&2
        exit 2
      fi
      wait_pid="$2"
      shift 2
      ;;
    *)
      printf 'Usage: %s [--check | --apply [--wait-pid <pid>]]\n' "$0" >&2
      exit 2
      ;;
  esac
done

updater="$(cd "$(dirname "$0")/.." && pwd)"
launch_app="/Applications/Bypass Paywalls Clean for Safari.app"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/bpc-app-update.XXXXXXXX")"

cleanup() {
  rm -rf "$scratch"
}
trap cleanup EXIT

compute_extension_hash() {
  local dir="$1"
  (
    cd "$dir"
    /usr/bin/find . -type f -not -name '.DS_Store' -print0 \
      | LC_ALL=C /usr/bin/sort -z \
      | while IFS= read -r -d '' file; do
          printf '%s\0' "$file"
          /usr/bin/shasum -a 256 "$file"
        done \
      | /usr/bin/shasum -a 256 | /usr/bin/awk '{print $1}'
  )
}

unset BPC_SIGNING_IDENTITY BPC_EXTENSION_SOURCE GIT_SSL_NO_VERIFY
if [[ ! -t 0 ]]; then
  export GIT_TERMINAL_PROMPT=0
fi

if [[ "$mode" == "apply" ]]; then
  if ! /usr/bin/xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
    printf 'ERROR:Install Xcode and select it for command-line builds, then try again.\n' >&2
    exit 1
  fi
fi

repository='https://github.com/huseyinbal05/bypass-paywalls-clean-safari.git'
resolved_url="$(/usr/bin/git ls-remote --get-url "$repository" 2>/dev/null || true)"
case "$resolved_url" in
  'https://github.com/huseyinbal05/bypass-paywalls-clean-safari.git'|\
  'https://github.com/huseyinbal05/bypass-paywalls-clean-safari'|\
  'git@github.com:huseyinbal05/bypass-paywalls-clean-safari.git'|\
  'git@github.com:huseyinbal05/bypass-paywalls-clean-safari'|\
  'ssh://git@github.com/huseyinbal05/bypass-paywalls-clean-safari.git'|\
  'ssh://git@github.com/huseyinbal05/bypass-paywalls-clean-safari')
    ;;
  *)
    printf 'ERROR:Git rewrites the update repository URL to an unexpected location. Review your Git configuration and try again.\n' >&2
    exit 1
    ;;
esac

printf 'STATUS:Fetching latest extension files from GitHub…\n'
if ! /usr/bin/git -c core.hooksPath=/dev/null -c init.templateDir= \
    -c protocol.allow=never -c protocol.https.allow=always -c protocol.ssh.allow=always \
    -c "http.$repository.sslVerify=true" \
    clone --quiet --depth 1 --single-branch --branch main --no-tags --no-checkout -- \
    "$repository" "$scratch/source"; then
  printf 'ERROR:Could not fetch updates from GitHub. Check your connection and Git credentials (HTTPS or SSH).\n' >&2
  exit 1
fi

if [[ "$(/usr/bin/git -C "$scratch/source" symbolic-ref --quiet HEAD 2>/dev/null || true)" != refs/heads/main ]]; then
  printf 'ERROR:The update repository did not provide its main branch.\n' >&2
  exit 1
fi
if /usr/bin/git -C "$scratch/source" ls-tree -r HEAD -- Extension | /usr/bin/grep -E '^(120000|160000) ' >/dev/null; then
  printf 'ERROR:The downloaded extension contains a symbolic link or submodule.\n' >&2
  exit 1
fi

/usr/bin/git -C "$scratch/source" archive HEAD Extension | /usr/bin/tar -xf - -C "$scratch"
if [[ ! -f "$scratch/Extension/manifest.json" ]]; then
  printf 'ERROR:The downloaded extension is missing manifest.json.\n' >&2
  exit 1
fi

remote_version="$(/usr/bin/plutil -extract version raw "$scratch/Extension/manifest.json" 2>/dev/null || true)"
if [[ -z "$remote_version" ]]; then
  printf 'ERROR:Could not read the remote extension version.\n' >&2
  exit 1
fi
remote_hash="$(compute_extension_hash "$scratch/Extension")"

if [[ "$mode" == "check" ]]; then
  installed_version=""
  installed_hash=""
  if [[ -f "$launch_app/Contents/Info.plist" ]]; then
    installed_version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$launch_app/Contents/Info.plist" 2>/dev/null || true)"
    installed_hash="$(/usr/libexec/PlistBuddy -c 'Print :BPCExtensionHash' "$launch_app/Contents/Info.plist" 2>/dev/null || true)"
  fi

  if [[ -n "$installed_hash" && "$installed_hash" == "$remote_hash" ]]; then
    printf 'UP_TO_DATE:%s:%s\n' "${installed_version:-$remote_version}" "$remote_hash"
  else
    printf 'UPDATE_AVAILABLE:%s:%s:%s\n' "${installed_version:-unknown}" "$remote_version" "$remote_hash"
  fi
  exit 0
fi

# Only execute scripts bundled with the installed app; Git supplies Extension/ files only.
cp -R "$updater/App" "$updater/script" "$scratch/"
cd "$scratch"

if [[ -n "$wait_pid" ]]; then
  "$scratch/script/build_and_run.sh" --install --wait-pid "$wait_pid"
else
  "$scratch/script/build_and_run.sh" --install
fi
