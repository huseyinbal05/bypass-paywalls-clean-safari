#!/bin/bash
set -euo pipefail

mode="run"
case "${1:-}" in
  '') ;;
  --build-only) mode="build-only" ;;
  --install) mode="install" ;;
  *)
    printf 'Usage: %s [--build-only | --install]\n' "$0" >&2
    exit 2
    ;;
esac

if [[ $# -gt 1 ]]; then
  printf 'Usage: %s [--build-only | --install]\n' "$0" >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
app_name="Bypass Paywalls Clean for Safari"
build_dir="$root/build"
archive="$build_dir/$app_name.zip"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/bpc-safari.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$build_dir"

signing_identity="${BPC_SIGNING_IDENTITY:-}"
if [[ -z "${BPC_SIGNING_IDENTITY+x}" && "$mode" == "install" ]]; then
  dev_identities=()
  while IFS= read -r line; do
    if [[ "$line" =~ ([0-9A-Fa-f]{40})[[:space:]]+\"Apple\ Development: ]]; then
      dev_identities+=("${BASH_REMATCH[1]}")
    fi
  done < <(/usr/bin/security find-identity -v -p codesigning 2>/dev/null || true)
  if [[ ${#dev_identities[@]} -eq 1 ]]; then
    signing_identity="${dev_identities[0]}"
  fi
fi

xcrun safari-web-extension-packager \
  --macos-only --no-open --no-prompt --swift --copy-resources \
  --app-name "$app_name" --bundle-identifier org.bpc.safari.Bypass-Paywalls-Clean-for-Safari \
  --project-location "$scratch" "$root/Extension"

xcodebuild -quiet -project "$scratch/$app_name/$app_name.xcodeproj" \
  -scheme "$app_name" -configuration Release -destination "platform=macOS,arch=$(uname -m)" \
  -derivedDataPath "$scratch/DerivedData" \
  CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= CURRENT_PROJECT_VERSION=14 build

product="$scratch/DerivedData/Build/Products/Release/$app_name.app"
if [[ -n "$signing_identity" && "$signing_identity" != "-" ]]; then
  while IFS= read -r -d '' dylib; do
    /usr/bin/codesign --force --timestamp=none --sign "$signing_identity" "$dylib"
  done < <(find "$product/Contents" -type f -name '*.dylib' -print0)

  extension="$product/Contents/PlugIns/$app_name Extension.appex"
  for bundle in "$extension" "$product"; do
    /usr/bin/codesign --force --timestamp=none --sign "$signing_identity" \
      --preserve-metadata=entitlements "$bundle"
  done
fi
/usr/bin/codesign --verify --deep --strict "$product"
/usr/bin/ditto -c -k --keepParent --norsrc --noextattr --noqtn "$product" "$scratch/$app_name.zip"
mv -f "$scratch/$app_name.zip" "$archive"
printf '%s\n' "$archive"

if [[ "$mode" != "build-only" ]]; then
  if [[ "$mode" == "install" ]]; then
    launch_dir="/Applications"
  else
    launch_dir="${TMPDIR:-/tmp}/bpc-safari-local"
    mkdir -p "$launch_dir"
  fi
  launch_app="$launch_dir/$app_name.app"
  staged_app="$launch_dir/.$app_name.app.staging.$$"
  previous_app="$scratch/previous.app"

  cleanup_staging() {
    rm -rf "$staged_app" "$scratch"
  }
  trap cleanup_staging EXIT

  /usr/bin/ditto "$product" "$staged_app"
  # Reuse one app path so Safari does not register another copy on every build.
  if [[ -e "$launch_app" ]]; then
    mv "$launch_app" "$previous_app"
  fi
  if ! mv "$staged_app" "$launch_app"; then
    if [[ -e "$previous_app" ]]; then
      mv "$previous_app" "$launch_app"
    fi
    exit 1
  fi

  open "$launch_app"
fi
