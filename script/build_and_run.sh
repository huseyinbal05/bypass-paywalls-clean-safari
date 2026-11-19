#!/bin/bash
set -euo pipefail

case "${1:-}" in
  ''|--build-only) ;;
  *)
    printf 'Usage: %s [--build-only]\n' "$0" >&2
    exit 2
    ;;
esac

root="$(cd "$(dirname "$0")/.." && pwd)"
app_name="Bypass Paywalls Clean for Safari"
build_dir="$root/build"
archive="$build_dir/$app_name.zip"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/bpc-safari.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$build_dir"

xcrun safari-web-extension-packager \
  --macos-only --no-open --no-prompt --swift --copy-resources \
  --app-name "$app_name" --bundle-identifier org.bpc.safari.Bypass-Paywalls-Clean-for-Safari \
  --project-location "$scratch" "$root/Extension"

xcodebuild -quiet -project "$scratch/$app_name/$app_name.xcodeproj" \
  -scheme "$app_name" -configuration Release -destination "platform=macOS,arch=$(uname -m)" \
  -derivedDataPath "$scratch/DerivedData" \
  CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= CURRENT_PROJECT_VERSION=11 build

product="$scratch/DerivedData/Build/Products/Release/$app_name.app"
if [[ -n "${BPC_SIGNING_IDENTITY:-}" ]]; then
  while IFS= read -r -d '' dylib; do
    /usr/bin/codesign --force --timestamp=none --sign "$BPC_SIGNING_IDENTITY" "$dylib"
  done < <(find "$product/Contents" -type f -name '*.dylib' -print0)

  extension="$product/Contents/PlugIns/$app_name Extension.appex"
  for bundle in "$extension" "$product"; do
    /usr/bin/codesign --force --timestamp=none --sign "$BPC_SIGNING_IDENTITY" \
      --preserve-metadata=entitlements "$bundle"
  done
fi
/usr/bin/codesign --verify --deep --strict "$product"
/usr/bin/ditto -c -k --keepParent --norsrc --noextattr --noqtn "$product" "$scratch/$app_name.zip"
mv -f "$scratch/$app_name.zip" "$archive"
printf '%s\n' "$archive"

if [[ "${1:-}" != --build-only ]]; then
  launch_dir="${TMPDIR:-/tmp}/bpc-safari-local"
  launch_app="$launch_dir/$app_name.app"
  previous_app="$scratch/previous.app"
  mkdir -p "$launch_dir"

  # Reuse one app path so Safari does not register another copy on every build.
  if [[ -e "$launch_app" ]]; then
    mv "$launch_app" "$previous_app"
  fi
  if ! mv "$product" "$launch_app"; then
    if [[ -e "$previous_app" ]]; then
      mv "$previous_app" "$launch_app"
    fi
    exit 1
  fi

  open "$launch_app"
fi
