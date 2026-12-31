#!/bin/bash
# Archives the app, signs it in Apple's cloud, and uploads it to TestFlight.
# Without --yes it only checks the settings and says what it would do.
set -euo pipefail
cd "$(dirname "$0")/.."

missing=()
for v in ASC_KEY_ID ASC_ISSUER_ID ASC_PRIVATE_KEY APPLE_TEAM_ID; do
  [ -n "${!v:-}" ] || missing+=("$v")
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "Missing settings: ${missing[*]}. See apps/ios/README.md." >&2
  exit 1
fi
[[ $APPLE_TEAM_ID =~ ^[A-Z0-9]{10}$ ]] || { echo "APPLE_TEAM_ID should be 10 letters and digits" >&2; exit 1; }
[[ $ASC_KEY_ID =~ ^[A-Z0-9]{10}$ ]] || { echo "ASC_KEY_ID should be 10 letters and digits" >&2; exit 1; }
[[ $ASC_PRIVATE_KEY == *"BEGIN PRIVATE KEY"* ]] || { echo "ASC_PRIVATE_KEY should hold the text of the .p8 file" >&2; exit 1; }

build=${BUILD_NUMBER:-$(date -u +%y%m%d%H%M)}
version=${VERSION:-0.1.0}
[[ $build =~ ^[0-9]+$ && $version =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "Bad version or build number" >&2; exit 1; }

if [ "${1:-}" != --yes ]; then
  echo "Would upload Zolvery $version ($build) to TestFlight for team $APPLE_TEAM_ID. Add --yes to do it."
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
key=$work/AuthKey_$ASC_KEY_ID.p8
(umask 077 && printf '%s\n' "$ASC_PRIVATE_KEY" >"$key")
auth=(-allowProvisioningUpdates -authenticationKeyPath "$key" -authenticationKeyID "$ASC_KEY_ID"
  -authenticationKeyIssuerID "$ASC_ISSUER_ID")

scripts/archive.sh "$work/Zolvery.xcarchive" "$APPLE_TEAM_ID" "$build" "$version"

cat >"$work/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST

xcodebuild -exportArchive -archivePath "$work/Zolvery.xcarchive" -exportOptionsPlist "$work/export.plist" \
  -exportPath "$work/export" "${auth[@]}"
echo "Uploaded Zolvery $version ($build) to TestFlight."
