#!/bin/bash
set -euo pipefail

mode="run"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --install)
      if [[ "$mode" != "run" ]]; then
        printf 'Usage: %s [--install | --build-only]\n' "$0" >&2
        exit 2
      fi
      mode="install"
      shift
      ;;
    --build-only)
      if [[ "$mode" != "run" ]]; then
        printf 'Usage: %s [--install | --build-only]\n' "$0" >&2
        exit 2
      fi
      mode="build-only"
      shift
      ;;
    *)
      printf 'Usage: %s [--install | --build-only]\n' "$0" >&2
      exit 2
      ;;
  esac
done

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

root="$(cd "$(/usr/bin/dirname "$0")/.." && pwd)"
extension_source="${BPC_EXTENSION_SOURCE:-$root/Extension}"
app_name="Bypass Paywalls Clean for Safari"
bundle_id="org.bpc.safari.Bypass-Paywalls-Clean-for-Safari"

if [[ ! -f "$extension_source/manifest.json" ]]; then
  printf 'ERROR:Extension manifest.json not found at %s\n' "$extension_source" >&2
  exit 1
fi

marketing_version="$(/usr/bin/plutil -extract version raw "$extension_source/manifest.json" 2>/dev/null || true)"
if [[ -z "$marketing_version" ]]; then
  marketing_version="1.0"
fi
if ! [[ "$marketing_version" =~ ^[0-9]+(\.[0-9]+){1,3}$ ]]; then
  printf 'ERROR:Invalid extension version in manifest.json: %s\n' "$marketing_version" >&2
  exit 1
fi
build_version=17
extension_hash="$(compute_extension_hash "$extension_source")"
app_hash="$(compute_app_hash "$root")"

scratch=""
staging_dir=""
staged_app=""
previous_app=""
launch_app=""

cleanup() {
  if [[ -n "$scratch" ]]; then
    /bin/rm -rf "$scratch"
  fi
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

if [[ "$mode" == "install" ]]; then
  launch_dir="/Applications"
  launch_app="$launch_dir/$app_name.app"
  if [[ ! -w "$launch_dir" ]]; then
    printf 'ERROR:%s is not writable by this account.\n' "$launch_dir" >&2
    exit 1
  fi
  if ! acquire_install_lock; then
    printf 'ERROR:Another Safari extension installation is in progress.\n' >&2
    exit 1
  fi

  if [[ -f "$launch_app/Contents/Info.plist" ]]; then
    installed_build="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$launch_app/Contents/Info.plist" 2>/dev/null || true)"
    if [[ "$installed_build" =~ ^[0-9]+$ ]] && (( installed_build >= build_version )); then
      build_version=$((installed_build + 1))
    fi
  fi
fi

scratch="$(/usr/bin/mktemp -d "${TMPDIR:-/tmp}/bpc-safari.XXXXXXXX")"

signing_identity="${BPC_SIGNING_IDENTITY:-}"
installed_requirement=""
if [[ -z "${BPC_SIGNING_IDENTITY+x}" && "$mode" == "install" ]]; then
  installed_cert_sha1=""
  if [[ -e "$launch_app" ]]; then
    installed_signature="$(/usr/bin/codesign -dvv "$launch_app" 2>&1 || true)"
    if [[ "$installed_signature" == *"code object is not signed at all"* ]]; then
      installed_requirement=""
    elif ! printf '%s\n' "$installed_signature" | /usr/bin/grep -qx 'Signature=adhoc'; then
      installed_requirement="$(/usr/bin/codesign -d -r- "$launch_app" 2>&1 | /usr/bin/sed -n 's/^designated => //p' || true)"
      if [[ -z "$installed_requirement" ]]; then
        printf 'ERROR:Could not read the installed app’s signing requirement.\n' >&2
        exit 1
      fi
      /usr/bin/codesign -d --extract-certificates="$scratch/installed-cert-" "$launch_app" >/dev/null 2>&1 || true
      if [[ -f "$scratch/installed-cert-0" ]]; then
        installed_cert_sha1="$(/usr/bin/shasum -a 1 "$scratch/installed-cert-0" 2>/dev/null | /usr/bin/awk '{print $1}' | /usr/bin/tr '[:lower:]' '[:upper:]' || true)"
      fi
    fi
  fi

  dev_identities=()
  cn_match=""
  identity_pattern='([0-9A-Fa-f]{40})[[:space:]]+"([^"]+)"'
  while IFS= read -r line; do
    if [[ "$line" =~ $identity_pattern ]]; then
      candidate_hash="$(printf '%s' "${BASH_REMATCH[1]}" | /usr/bin/tr '[:lower:]' '[:upper:]')"
      candidate_name="${BASH_REMATCH[2]}"
      if [[ "$candidate_name" == "Apple Development:"* ]]; then
        dev_identities+=("$candidate_hash")
      fi
      if [[ -n "$installed_cert_sha1" && "$candidate_hash" == "$installed_cert_sha1" ]]; then
        signing_identity="$candidate_hash"
        break
      fi
      if [[ -z "$cn_match" && -n "$installed_requirement" && "$installed_requirement" == *"certificate leaf[subject.CN] = \"$candidate_name\""* ]]; then
        cn_match="$candidate_hash"
      fi
    fi
  done < <(/usr/bin/security find-identity -v -p codesigning 2>/dev/null || true)

  if [[ -z "$signing_identity" && -z "$installed_cert_sha1" && -n "$cn_match" ]]; then
    signing_identity="$cn_match"
  fi
  if [[ -z "$installed_requirement" && -z "$signing_identity" ]]; then
    if [[ ${#dev_identities[@]} -eq 1 ]]; then
      signing_identity="${dev_identities[0]}"
    elif [[ ${#dev_identities[@]} -gt 1 ]]; then
      printf 'WARNING:Multiple Apple Development certificates found in Keychain; building ad-hoc. Set BPC_SIGNING_IDENTITY=<40-char hash> (from `security find-identity -v -p codesigning`) to enable in-app updates.\n' >&2
    fi
  fi
  if [[ -n "$installed_requirement" && -z "$signing_identity" ]]; then
    printf 'ERROR:The installed app is signed, but its signing identity was not found in Keychain.\n' >&2
    exit 1
  fi
fi

if /usr/bin/xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
  safari_packager="safari-web-extension-packager"
elif /usr/bin/xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  safari_packager="safari-web-extension-converter"
else
  printf 'ERROR:Could not find safari-web-extension-packager or safari-web-extension-converter. Install Xcode and try again.\n' >&2
  exit 1
fi

printf 'STATUS:Building Safari extension (%s, build %s)…\n' "$marketing_version" "$build_version"
/usr/bin/xcrun "$safari_packager" \
  --macos-only --no-open --no-prompt --swift --copy-resources \
  --app-name "$app_name" --bundle-identifier "$bundle_id" \
  --project-location "$scratch" "$extension_source" >/dev/null

proj_app_dir="$scratch/$app_name/$app_name"
/bin/cp "$root/App/AppDelegate.swift" "$proj_app_dir/AppDelegate.swift"
/bin/cp "$root/App/ViewController.swift" "$proj_app_dir/ViewController.swift"
/bin/cp "$root/App/Main.html" "$proj_app_dir/Resources/Base.lproj/Main.html"
/bin/cp "$root/App/Script.js" "$proj_app_dir/Resources/Script.js"
/bin/cp "$root/App/Style.css" "$proj_app_dir/Resources/Style.css"

deployment_target="${BPC_MACOSX_DEPLOYMENT_TARGET:-13.0}"
xcodebuild_args=(
  -quiet
  -project "$scratch/$app_name/$app_name.xcodeproj"
  -scheme "$app_name"
  -configuration Release
  -derivedDataPath "$scratch/DerivedData"
  -destination "platform=macOS,arch=$(/usr/bin/uname -m)"
  CODE_SIGN_IDENTITY=-
  DEVELOPMENT_TEAM=
  MACOSX_DEPLOYMENT_TARGET="$deployment_target"
  MARKETING_VERSION="$marketing_version"
  CURRENT_PROJECT_VERSION="$build_version"
)

/usr/bin/xcodebuild "${xcodebuild_args[@]}" build

product="$scratch/DerivedData/Build/Products/Release/$app_name.app"
/usr/libexec/PlistBuddy -c "Add :BPCExtensionHash string $extension_hash" "$product/Contents/Info.plist" >/dev/null 2>&1 \
  || /usr/libexec/PlistBuddy -c "Set :BPCExtensionHash $extension_hash" "$product/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :BPCAppHash string $app_hash" "$product/Contents/Info.plist" >/dev/null 2>&1 \
  || /usr/libexec/PlistBuddy -c "Set :BPCAppHash $app_hash" "$product/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Delete :CFBundleURLTypes" "$product/Contents/Info.plist" >/dev/null 2>&1 || true
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$product/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$product/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLName string org.bpc.safari.update" "$product/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$product/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string bpc-safari" "$product/Contents/Info.plist"

updater="$product/Contents/Resources/SourceUpdater"
/bin/mkdir -p "$updater/script"
/usr/bin/install -m 0755 "$root/script/update_from_source.sh" "$updater/script/"

printf 'STATUS:Signing and verifying…\n'
extension_path="Contents/PlugIns/$app_name Extension.appex"
if [[ -n "$signing_identity" && "$signing_identity" != "-" ]]; then
  while IFS= read -r -d '' dylib; do
    /usr/bin/codesign --force --timestamp=none --sign "$signing_identity" "$dylib"
  done < <(/usr/bin/find "$product/Contents" -type f -name '*.dylib' -print0)
fi

# Keep App Sandbox strictly enabled on the Safari Web Extension (.appex) and strip get-task-allow.
ext_entitlements="$scratch/ext-entitlements.plist"
/usr/bin/codesign -d --entitlements - --xml "$product/$extension_path" > "$ext_entitlements" 2>/dev/null
if [[ "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.security.app-sandbox' "$ext_entitlements" 2>/dev/null || true)" != true ]]; then
  printf 'ERROR:The generated Safari extension is missing its App Sandbox entitlement.\n' >&2
  exit 1
fi
if /usr/libexec/PlistBuddy -c 'Print :com.apple.security.get-task-allow' "$ext_entitlements" >/dev/null 2>&1; then
  /usr/libexec/PlistBuddy -c 'Delete :com.apple.security.get-task-allow' "$ext_entitlements"
fi
/usr/bin/codesign --force --timestamp=none --sign "${signing_identity:--}" \
  --preserve-metadata=flags --entitlements "$ext_entitlements" "$product/$extension_path"

# Sign the companion host app without App Sandbox (and without get-task-allow) so in-app updates work cleanly.
/usr/bin/codesign --force --timestamp=none --sign "${signing_identity:--}" \
  --preserve-metadata=flags "$product"

/usr/bin/codesign --verify --deep --strict "$product"

if [[ -n "$installed_requirement" ]]; then
  extension_requirement="$(/usr/bin/codesign -d -r- "$launch_app/$extension_path" 2>&1 | /usr/bin/sed -n 's/^designated => //p' || true)"
  if [[ -z "$extension_requirement" ]] ||
      ! /usr/bin/codesign --verify -R "=$installed_requirement" "$product" ||
      ! /usr/bin/codesign --verify -R "=$extension_requirement" "$product/$extension_path"; then
    printf 'ERROR:The new build’s signature does not match the installed app and extension.\n' >&2
    exit 1
  fi
fi

if [[ "$mode" == "build-only" ]]; then
  printf 'Built and verified %s (%s, build %s)\n' "$app_name.app" "$marketing_version" "$build_version"
  exit 0
fi

if [[ "$mode" == "run" ]]; then
  launch_dir="${TMPDIR:-/tmp}/bpc-safari-local"
  /bin/mkdir -p "$launch_dir"
  launch_app="$launch_dir/$app_name.app"
fi

staging_dir="$(/usr/bin/mktemp -d "$launch_dir/.bpc-safari.XXXXXXXX")"
staged_app="$staging_dir/$app_name.app"
previous_app="$staging_dir/previous.app"

/usr/bin/ditto "$product" "$staged_app"

# Quit any running instance before swapping so `open` launches the new build.
if [[ "$mode" == "install" ]] && /usr/bin/pgrep -fx "$launch_app/Contents/MacOS/$app_name" >/dev/null 2>&1; then
  /usr/bin/osascript -e "tell application id \"$bundle_id\" to quit" >/dev/null 2>&1 || true
  for _ in $(/usr/bin/seq 1 30); do
    /usr/bin/pgrep -fx "$launch_app/Contents/MacOS/$app_name" >/dev/null 2>&1 || break
    /bin/sleep 0.1
  done
fi

# Reuse one app path so Safari does not register another copy on every build.
if [[ -e "$launch_app" ]]; then
  /bin/mv "$launch_app" "$previous_app"
fi
/bin/mv "$staged_app" "$launch_app"

if [[ "$mode" == "install" ]]; then
  printf 'Installed %s (%s, build %s)\n' "$launch_app" "$marketing_version" "$build_version"
  /usr/bin/open "$launch_app" || printf 'Open the updated app from Applications.\n' >&2
else
  /usr/bin/open "$launch_app"
fi
