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

app_name="Bypass Paywalls Clean for Safari"
bundle_id="org.bpc.safari.Bypass-Paywalls-Clean-for-Safari"
launch_dir="/Applications"
launch_app="$launch_dir/$app_name.app"
extension_path="Contents/PlugIns/$app_name Extension.appex"
scratch="$(/usr/bin/mktemp -d "${TMPDIR:-/tmp}/bpc-app-update.XXXXXXXX")"
staging_dir=""
staged_app=""
previous_app=""
install_lock_dir=""

acquire_install_lock() {
  local lock_dir="${1:-$(/usr/bin/getconf DARWIN_USER_TEMP_DIR)bpc-safari-install.lock.d}"
  local pid_file="$lock_dir/pid"
  local existing_pid=""
  if /bin/mkdir "$lock_dir" 2>/dev/null; then
    printf '%s\n' "$$" > "$pid_file"
    install_lock_dir="$lock_dir"
    return 0
  fi
  if [[ ! -f "$pid_file" ]]; then
    /bin/sleep 0.2
  fi
  if [[ -f "$pid_file" ]]; then
    existing_pid="$(/bin/cat "$pid_file" 2>/dev/null || true)"
  fi
  if [[ -z "$existing_pid" ]] || ! [[ "$existing_pid" =~ ^[0-9]+$ ]] || ! kill -0 "$existing_pid" 2>/dev/null; then
    /bin/rm -rf "$lock_dir" 2>/dev/null || true
    if /bin/mkdir "$lock_dir" 2>/dev/null; then
      printf '%s\n' "$$" > "$pid_file"
      install_lock_dir="$lock_dir"
      return 0
    fi
  fi
  return 1
}

release_install_lock() {
  if [[ -n "$install_lock_dir" && -d "$install_lock_dir" ]]; then
    /bin/rm -rf "$install_lock_dir" 2>/dev/null || true
    install_lock_dir=""
  fi
}

cleanup() {
  /bin/rm -rf "$scratch"
  if [[ -n "$staging_dir" ]]; then
    if [[ -n "$previous_app" && -e "$previous_app" && ! -e "$launch_app" ]]; then
      if ! /bin/mv "$previous_app" "$launch_app"; then
        printf 'ERROR:The previous app is still available at %s\n' "$previous_app" >&2
        release_install_lock
        return
      fi
    fi
    /bin/rm -rf "$staging_dir"
  fi
  release_install_lock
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

compute_app_hash() {
  local dir="$1"
  (
    cd "$dir"
    /usr/bin/find ./App ./script/update_from_source.sh -type f -not -name '.DS_Store' -print0 \
      | LC_ALL=C /usr/bin/sort -z \
      | while IFS= read -r -d '' file; do
          printf '%s\0' "$file"
          /usr/bin/shasum -a 256 "$file"
        done \
      | /usr/bin/shasum -a 256 | /usr/bin/awk '{print $1}'
  )
}

# Compare dotted numeric versions without interpreting leading zeroes as octal.
# Print -1, 0, or 1 when the first version is older, equal, or newer.
compare_versions() {
  local left="$1" right="$2" a b i
  local -a left_parts right_parts
  [[ "$left" =~ ^[0-9]+(\.[0-9]+){1,3}$ && "$right" =~ ^[0-9]+(\.[0-9]+){1,3}$ ]] || return 1
  IFS=. read -r -a left_parts <<< "$left"
  IFS=. read -r -a right_parts <<< "$right"
  for ((i = 0; i < 4; i++)); do
    a="${left_parts[i]:-0}"; b="${right_parts[i]:-0}"
    while [[ ${#a} -gt 1 && "$a" == 0* ]]; do a="${a#0}"; done
    while [[ ${#b} -gt 1 && "$b" == 0* ]]; do b="${b#0}"; done
    if (( ${#a} < ${#b} )) || { (( ${#a} == ${#b} )) && [[ "$a" < "$b" ]]; }; then
      printf '%s\n' -1; return
    fi
    if (( ${#a} > ${#b} )) || { (( ${#a} == ${#b} )) && [[ "$a" > "$b" ]]; }; then
      printf '%s\n' 1; return
    fi
  done
  printf '%s\n' 0
}

read_installed_version() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$launch_app/Contents/Info.plist" 2>/dev/null || true
}

read_installed_plist_key() {
  local key="$1"
  if [[ -f "$launch_app/Contents/Info.plist" ]]; then
    /usr/libexec/PlistBuddy -c "Print :$key" "$launch_app/Contents/Info.plist" 2>/dev/null || true
  fi
}

emit_check_result() {
  local remote_version="$1" remote_hash="$2" remote_app_hash="$3"
  local installed_version installed_hash installed_app_hash version_order=""
  installed_version="$(read_installed_version)"
  if [[ -n "$installed_version" ]]; then
    if ! version_order="$(compare_versions "$remote_version" "$installed_version")"; then
      return 1
    fi
  fi
  installed_hash="$(read_installed_plist_key BPCExtensionHash)"
  installed_app_hash="$(read_installed_plist_key BPCAppHash)"
  if [[ -n "$installed_app_hash" && -n "$remote_app_hash" && "$installed_app_hash" != "$remote_app_hash" ]]; then
    printf 'APP_UPDATE_AVAILABLE\n'
  fi
  if [[ "$version_order" == -1 || ( -n "$installed_hash" && "$installed_hash" == "$remote_hash" ) ]]; then
    printf 'UP_TO_DATE:%s:%s\n' "${installed_version:-$remote_version}" "$remote_hash"
  else
    printf 'UPDATE_AVAILABLE:%s:%s:%s\n' "${installed_version:-unknown}" "$remote_version" "$remote_hash"
  fi
}

metadata_url='https://raw.githubusercontent.com/huseyinbal05/bypass-paywalls-clean-safari/main/update-metadata.json'
if [[ "$mode" == "check" ]]; then
  metadata_file="$scratch/update-metadata.json"
  if /usr/bin/curl -fsSL --proto '=https' --tlsv1.2 --max-time 15 -o "$metadata_file" "$metadata_url" 2>/dev/null; then
    meta_version="$(/usr/bin/plutil -extract version raw "$metadata_file" 2>/dev/null || true)"
    meta_ext_hash="$(/usr/bin/plutil -extract extension_hash raw "$metadata_file" 2>/dev/null || true)"
    meta_app_hash="$(/usr/bin/plutil -extract app_hash raw "$metadata_file" 2>/dev/null || true)"
    if [[ "$meta_version" =~ ^[0-9]+(\.[0-9]+){1,3}$ && "$meta_ext_hash" =~ ^[0-9a-f]{64}$ && "$meta_app_hash" =~ ^[0-9a-f]{64}$ ]]; then
      if emit_check_result "$meta_version" "$meta_ext_hash" "$meta_app_hash"; then
        exit 0
      fi
    fi
  fi
fi

unset BPC_SIGNING_IDENTITY BPC_EXTENSION_SOURCE GIT_SSL_NO_VERIFY
if [[ ! -t 0 ]]; then
  export GIT_TERMINAL_PROMPT=0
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
    -c core.fsmonitor=false -c core.symlinks=false \
    -c protocol.allow=never -c protocol.https.allow=always -c protocol.ssh.allow=always \
    -c http.sslVerify=true \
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
installed_version="$(read_installed_version)"
version_order=""
if [[ -n "$installed_version" ]]; then
  if ! version_order="$(compare_versions "$remote_version" "$installed_version")"; then
    printf 'ERROR:Could not compare the installed and remote extension versions.\n' >&2
    exit 1
  fi
fi

if [[ "$mode" == "check" ]]; then
  remote_app_hash=""
  if ! /usr/bin/git -C "$scratch/source" ls-tree -r HEAD -- App script/update_from_source.sh 2>/dev/null | /usr/bin/grep -E '^(120000|160000) ' >/dev/null; then
    if /usr/bin/git -C "$scratch/source" archive HEAD App script/update_from_source.sh 2>/dev/null | /usr/bin/tar -xf - -C "$scratch" 2>/dev/null; then
      if [[ -d "$scratch/App" && -f "$scratch/script/update_from_source.sh" ]]; then
        remote_app_hash="$(compute_app_hash "$scratch")"
      fi
    fi
  fi
  emit_check_result "$remote_version" "$remote_hash" "$remote_app_hash"
  exit 0
fi

if [[ ! -d "$launch_app/$extension_path" ]]; then
  printf 'ERROR:Installed Safari app not found in %s.\n' "$launch_dir" >&2
  exit 1
fi
if [[ ! -w "$launch_dir" ]]; then
  printf 'ERROR:%s is not writable by this account.\n' "$launch_dir" >&2
  exit 1
fi

if ! acquire_install_lock; then
  printf 'ERROR:Another Safari extension installation is in progress.\n' >&2
  exit 1
fi

if [[ -z "$wait_pid" ]] && ! /usr/bin/codesign --verify --deep --strict "$launch_app" >/dev/null 2>&1; then
  printf 'ERROR:The installed app signature is invalid. Reinstall from your source checkout.\n' >&2
  exit 1
fi

# Re-read under the installation lock so a concurrent update cannot be downgraded.
installed_version="$(read_installed_version)"
if [[ -z "$installed_version" ]] || ! version_order="$(compare_versions "$remote_version" "$installed_version")"; then
  printf 'ERROR:Could not compare the installed and remote extension versions.\n' >&2
  exit 1
fi
if [[ "$version_order" == -1 ]]; then
  printf 'ERROR:The GitHub version (%s) is older than the installed version (%s); update cancelled.\n' "$remote_version" "$installed_version" >&2
  exit 1
fi

# Resolve the signing identity matching the currently installed app.
installed_signature="$(/usr/bin/codesign -dvv "$launch_app" 2>&1 || true)"
installed_requirement=""
signing_identity="-"
if [[ "$installed_signature" != *"code object is not signed at all"* ]] &&
    ! printf '%s\n' "$installed_signature" | /usr/bin/grep -qx 'Signature=adhoc'; then
  installed_requirement="$(/usr/bin/codesign -d -r- "$launch_app" 2>&1 | /usr/bin/sed -n 's/^designated => //p' || true)"
  if [[ -z "$installed_requirement" ]]; then
    printf 'ERROR:Could not read the installed app’s signing requirement.\n' >&2
    exit 1
  fi
  installed_cert_sha1=""
  /usr/bin/codesign -d --extract-certificates="$scratch/installed-cert-" "$launch_app" >/dev/null 2>&1 || true
  if [[ -f "$scratch/installed-cert-0" ]]; then
    installed_cert_sha1="$(/usr/bin/shasum -a 1 "$scratch/installed-cert-0" 2>/dev/null | /usr/bin/awk '{print $1}' | /usr/bin/tr '[:lower:]' '[:upper:]' || true)"
  fi

  signing_identity=""
  cn_match=""
  identity_pattern='([0-9A-Fa-f]{40})[[:space:]]+"([^"]+)"'
  while IFS= read -r line; do
    if [[ "$line" =~ $identity_pattern ]]; then
      candidate_hash="$(printf '%s' "${BASH_REMATCH[1]}" | /usr/bin/tr '[:lower:]' '[:upper:]')"
      candidate_name="${BASH_REMATCH[2]}"
      if [[ -n "$installed_cert_sha1" && "$candidate_hash" == "$installed_cert_sha1" ]]; then
        signing_identity="$candidate_hash"
        break
      fi
      if [[ -z "$cn_match" && "$installed_requirement" == *"certificate leaf[subject.CN] = \"$candidate_name\""* ]]; then
        cn_match="$candidate_hash"
      fi
    fi
  done < <(/usr/bin/security find-identity -v -p codesigning 2>/dev/null || true)
  if [[ -z "$signing_identity" && -z "$installed_cert_sha1" && -n "$cn_match" ]]; then
    signing_identity="$cn_match"
  fi
  if [[ -z "$signing_identity" ]]; then
    printf 'ERROR:The installed app is signed, but its signing identity was not found in Keychain.\n' >&2
    exit 1
  fi
fi

build_version=17
if [[ -f "$launch_app/Contents/Info.plist" ]]; then
  installed_build="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$launch_app/Contents/Info.plist" 2>/dev/null || true)"
  if [[ "$installed_build" =~ ^[0-9]+$ ]] && (( installed_build >= build_version )); then
    build_version=$((installed_build + 1))
  fi
fi

printf 'STATUS:Updating extension files (%s, build %s)…\n' "$remote_version" "$build_version"
staging_dir="$(/usr/bin/mktemp -d "$launch_dir/.bpc-safari.XXXXXXXX")"
staged_app="$staging_dir/$app_name.app"
previous_app="$staging_dir/previous.app"

/usr/bin/ditto "$launch_app" "$staged_app"

ext_resources="$staged_app/$extension_path/Contents/Resources"
/bin/rm -rf "$ext_resources"
/bin/mkdir -p "$ext_resources"
/usr/bin/ditto "$scratch/Extension" "$ext_resources"

for plist in "$staged_app/Contents/Info.plist" "$staged_app/$extension_path/Contents/Info.plist"; do
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $remote_version" "$plist"
  /usr/libexec/PlistBuddy -c "Set :CFBundleVersion $build_version" "$plist"
done
/usr/libexec/PlistBuddy -c "Set :BPCExtensionHash $remote_hash" "$staged_app/Contents/Info.plist" >/dev/null 2>&1 \
  || /usr/libexec/PlistBuddy -c "Add :BPCExtensionHash string $remote_hash" "$staged_app/Contents/Info.plist"

printf 'STATUS:Signing and verifying…\n'
ext_entitlements="$scratch/ext-entitlements.plist"
/usr/bin/codesign -d --entitlements - --xml "$staged_app/$extension_path" > "$ext_entitlements" 2>/dev/null
if [[ "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.security.app-sandbox' "$ext_entitlements" 2>/dev/null || true)" != true ]]; then
  printf 'ERROR:The Safari extension is missing its App Sandbox entitlement.\n' >&2
  exit 1
fi
if /usr/libexec/PlistBuddy -c 'Print :com.apple.security.get-task-allow' "$ext_entitlements" >/dev/null 2>&1; then
  /usr/libexec/PlistBuddy -c 'Delete :com.apple.security.get-task-allow' "$ext_entitlements"
fi
/usr/bin/codesign --force --timestamp=none --sign "$signing_identity" \
  --preserve-metadata=flags --entitlements "$ext_entitlements" "$staged_app/$extension_path"

/usr/bin/codesign --force --timestamp=none --sign "$signing_identity" \
  --preserve-metadata=flags "$staged_app"

/usr/bin/codesign --verify --deep --strict "$staged_app"

if [[ -n "$installed_requirement" ]]; then
  extension_requirement="$(/usr/bin/codesign -d -r- "$launch_app/$extension_path" 2>&1 | /usr/bin/sed -n 's/^designated => //p' || true)"
  if [[ -z "$extension_requirement" ]] ||
      ! /usr/bin/codesign --verify -R "=$installed_requirement" "$staged_app" ||
      ! /usr/bin/codesign --verify -R "=$extension_requirement" "$staged_app/$extension_path"; then
    printf 'ERROR:The updated bundle’s signature does not match the installed app and extension.\n' >&2
    exit 1
  fi
fi

if [[ -n "$wait_pid" ]]; then
  printf 'STATUS:Installing update and relaunching…\n'
  swap_log="$(/usr/bin/getconf DARWIN_USER_TEMP_DIR)bpc-safari-update.log"
  trap - EXIT
  /usr/bin/nohup /bin/bash -c '
    wait_pid="$1"
    launch_app="$2"
    staged_app="$3"
    previous_app="$4"
    staging_dir="$5"
    scratch="$6"
    lock_dir="$7"
    swap_log="$8"

    if [[ -n "$lock_dir" && -d "$lock_dir" ]]; then
      printf "%s\n" "$$" > "$lock_dir/pid" 2>/dev/null || true
    fi

    cleanup_swap() {
      /bin/rm -rf "$scratch"
      if [[ -n "$lock_dir" && -d "$lock_dir" ]]; then
        /bin/rm -rf "$lock_dir" 2>/dev/null || true
      fi
    }

    for _ in $(/usr/bin/seq 1 50); do
      kill -0 "$wait_pid" 2>/dev/null || break
      /bin/sleep 0.1
    done
    if kill -0 "$wait_pid" 2>/dev/null; then
      kill "$wait_pid" 2>/dev/null || true
      for _ in $(/usr/bin/seq 1 20); do
        kill -0 "$wait_pid" 2>/dev/null || break
        /bin/sleep 0.1
      done
    fi

    if [[ -e "$launch_app" ]]; then
      if ! /bin/mv "$launch_app" "$previous_app"; then
        printf "Could not move existing app aside: %s\n" "$launch_app" >> "$swap_log"
        /bin/rm -rf "$staging_dir"
        cleanup_swap
        /usr/bin/open "$launch_app" >/dev/null 2>&1 || true
        exit 1
      fi
    fi
    if ! /bin/mv "$staged_app" "$launch_app"; then
      printf "Could not move staged app into place: %s\n" "$launch_app" >> "$swap_log"
      if [[ -e "$previous_app" && ! -e "$launch_app" ]]; then
        if /bin/mv "$previous_app" "$launch_app"; then
          /bin/rm -rf "$staging_dir"
          /usr/bin/open "$launch_app" >/dev/null 2>&1 || true
        else
          printf "Previous app remains at %s\n" "$previous_app" >> "$swap_log"
        fi
      fi
      cleanup_swap
      exit 1
    fi

    /bin/rm -rf "$staging_dir"
    cleanup_swap
    /usr/bin/open "$launch_app"
  ' _ "$wait_pid" "$launch_app" "$staged_app" "$previous_app" "$staging_dir" "$scratch" "$install_lock_dir" "$swap_log" \
    </dev/null >/dev/null 2>&1 &
  printf 'READY_TO_SWAP\n'
  exit 0
fi

if /usr/bin/pgrep -fx "$launch_app/Contents/MacOS/$app_name" >/dev/null 2>&1; then
  /usr/bin/osascript -e "tell application id \"$bundle_id\" to quit" >/dev/null 2>&1 || true
  for _ in $(/usr/bin/seq 1 30); do
    /usr/bin/pgrep -fx "$launch_app/Contents/MacOS/$app_name" >/dev/null 2>&1 || break
    /bin/sleep 0.1
  done
fi

if [[ -e "$launch_app" ]]; then
  /bin/mv "$launch_app" "$previous_app"
fi
/bin/mv "$staged_app" "$launch_app"
printf 'Updated %s (%s, build %s)\n' "$launch_app" "$remote_version" "$build_version"
/usr/bin/open "$launch_app" || printf 'Open the updated app from Applications.\n' >&2
