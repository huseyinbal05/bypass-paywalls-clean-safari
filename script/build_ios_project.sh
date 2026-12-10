#!/bin/bash
set -euo pipefail

open_xcode=false
verify_build=false
output_dir=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --open)
      open_xcode=true
      shift
      ;;
    --verify-build)
      verify_build=true
      shift
      ;;
    --output)
      if [[ $# -lt 2 ]]; then
        printf 'Usage: %s [--output <dir>] [--open] [--verify-build]\n' "$0" >&2
        exit 2
      fi
      output_dir="$2"
      shift 2
      ;;
    *)
      printf 'Usage: %s [--output <dir>] [--open] [--verify-build]\n' "$0" >&2
      exit 2
      ;;
  esac
done

root="$(cd "$(dirname "$0")/.." && pwd)"
extension_source="${BPC_EXTENSION_SOURCE:-$root/Extension}"
app_name="Bypass Paywalls Clean for Safari"
bundle_id="${BPC_IOS_BUNDLE_ID:-org.bpc.safari.Bypass-Paywalls-Clean-for-Safari}"
deployment_target="${BPC_IPHONEOS_DEPLOYMENT_TARGET:-15.0}"
output_dir="${output_dir:-$root/build/ios-project}"

if [[ ! -f "$extension_source/manifest.json" ]]; then
  printf 'Extension manifest.json not found at %s\n' "$extension_source" >&2
  exit 1
fi

marketing_version="$(/usr/bin/plutil -extract version raw "$extension_source/manifest.json" 2>/dev/null || true)"
if [[ -z "$marketing_version" ]]; then
  marketing_version="1.0"
fi
build_version="${BPC_BUILD_VERSION:-1}"

rm -rf "$output_dir"
mkdir -p "$output_dir"

if /usr/bin/xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
  safari_packager="safari-web-extension-packager"
elif /usr/bin/xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  safari_packager="safari-web-extension-converter"
else
  printf 'Could not find safari-web-extension-packager or safari-web-extension-converter. Install Xcode and try again.\n' >&2
  exit 1
fi

/usr/bin/xcrun "$safari_packager" \
  --ios-only --no-open --no-prompt --swift --copy-resources \
  --app-name "$app_name" \
  --bundle-identifier "$bundle_id" \
  --project-location "$output_dir" \
  "$extension_source"

project_path="$output_dir/$app_name/$app_name.xcodeproj"
if [[ -f "$project_path/project.pbxproj" ]]; then
  proj_file="$project_path/project.pbxproj"
elif [[ -f "$project_path/project.xcproj" ]]; then
  proj_file="$project_path/project.xcproj"
else
  proj_file=""
fi

if [[ -n "$proj_file" ]]; then
  /usr/bin/python3 - "$proj_file" "$marketing_version" "$build_version" "$deployment_target" << 'PY'
import re, sys
from pathlib import Path

proj_path = Path(sys.argv[1])
marketing_version, build_version, deployment_target = sys.argv[2:5]
text = proj_path.read_text(encoding="utf-8")
text = re.sub(r'MARKETING_VERSION = [^;]+;', f'MARKETING_VERSION = {marketing_version};', text)
text = re.sub(r'CURRENT_PROJECT_VERSION = [^;]+;', f'CURRENT_PROJECT_VERSION = {build_version};', text)
text = re.sub(r'IPHONEOS_DEPLOYMENT_TARGET = [^;]+;', f'IPHONEOS_DEPLOYMENT_TARGET = {deployment_target};', text)
proj_path.write_text(text, encoding="utf-8")
PY
fi

if [[ "$verify_build" == true ]]; then
  scratch="$(mktemp -d "${TMPDIR:-/tmp}/bpc-ios-verify.XXXXXXXX")"
  trap 'rm -rf "$scratch"' EXIT
  /usr/bin/xcodebuild -quiet \
    -project "$project_path" \
    -scheme "$app_name" \
    -configuration Release \
    -destination "generic/platform=iOS" \
    -derivedDataPath "$scratch/DerivedData" \
    MARKETING_VERSION="$marketing_version" \
    CURRENT_PROJECT_VERSION="$build_version" \
    IPHONEOS_DEPLOYMENT_TARGET="$deployment_target" \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    build
  printf 'Verified iOS build (%s, build %s)\n' "$marketing_version" "$build_version"
fi

printf 'Generated iOS Xcode project: %s\n' "$project_path"
printf 'Next steps:\n'
printf '  1. Open the project in Xcode and select your Team under Signing & Capabilities for both targets.\n'
printf '  2. Connect your iPhone or iPad and click Run.\n'
printf '  3. On your device, enable it in Settings -> Apps -> Safari -> Extensions.\n'

if [[ "$open_xcode" == true ]]; then
  /usr/bin/open "$project_path"
fi
