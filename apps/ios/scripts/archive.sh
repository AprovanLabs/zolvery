#!/bin/bash
# Builds the release archive: scripts/archive.sh <path> <team> [build] [version]
# Xcode wants a provisioning profile, and so a registered device, to sign an iOS
# archive that has entitlements. This archives unsigned and then adds an ad hoc
# signature that carries the entitlements. Exporting reads them from that signature
# and replaces it with Apple's cloud-managed certificate.
set -euo pipefail
out=$1 team=$2 build=${3:-1} version=${4:-1.0}
case $out in /*) ;; *) out=$PWD/$out ;; esac
cd "$(dirname "$0")/.."
scripts/project.sh
xcodebuild archive -project Zolvery.xcodeproj -scheme Zolvery -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out" -derivedDataPath build/derived \
  CURRENT_PROJECT_VERSION="$build" MARKETING_VERSION="$version" DEVELOPMENT_TEAM="$team" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=

app=$out/Products/Applications/Zolvery.app
read_key() { plutil -extract "$1" raw -o - "$2"; }
# Deleting an account linked to Apple needs the sign-in handoff in every build.
grep -aq '/api/auth/handoff/finish' "$app/$(read_key CFBundleExecutable "$app/Info.plist")" ||
  { echo "The app was built without the sign-in handoff" >&2; exit 1; }
id=$(read_key CFBundleIdentifier "$app/Info.plist")
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
entitlements=$work/entitlements.plist

sign() {
  local bundle=$1 info=$1/Info.plist source=Config/$2.entitlements group
  sed -e "s/\$(AppIdentifierPrefix)/$team./g" -e "s/\$(ZOLVERY_BUNDLE_ID)/$id/g" \
    "$source" >"$entitlements"
  if grep -q '\$(' "$entitlements"; then
    echo "$source uses a setting archive.sh doesn't fill in" >&2
    exit 1
  fi
  # TestFlight and App Store builds get push from Apple's production servers.
  if read_key aps-environment "$entitlements" >/dev/null 2>&1; then
    plutil -replace aps-environment -string production "$entitlements"
  fi
  plutil -replace application-identifier -string \
    "$team.$(read_key CFBundleIdentifier "$info")" "$entitlements"
  plutil -replace 'com\.apple\.developer\.team-identifier' -string "$team" "$entitlements"
  # An unsigned build leaves $(AppIdentifierPrefix) empty in Info.plist.
  group=$(read_key keychain-access-groups.0 "$entitlements")
  plutil -replace ZolveryKeychain -string "$group" "$info"
  plutil -replace ZolveryWidgetKeychain -string "$team.$id.widget" "$info"
  codesign --force --sign - --timestamp=none --generate-entitlement-der \
    --entitlements "$entitlements" "$bundle"
  codesign -d --entitlements - --xml "$bundle" 2>/dev/null >"$work/signed.plist"
  [ "$(read_key keychain-access-groups.0 "$work/signed.plist")" = "$group" ] ||
    { echo "$bundle lost its keychain entitlement" >&2; exit 1; }
}

# The extensions first, since the app's signature covers them.
sign "$app/PlugIns/ZolveryMessages.appex" Shared
sign "$app/PlugIns/ZolveryWidget.appex" Widget
sign "$app" App
codesign --verify --deep --strict "$app"
plutil -replace ApplicationProperties.Team -string "$team" "$out/Info.plist"
