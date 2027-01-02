#!/bin/bash
# Archives the app, signs it in Apple's cloud, and uploads it to TestFlight.
# Without --yes it only checks the settings and says what it would do.
# CI signs with an App Store Connect API key. On a Mac, --xcode uses the account signed in to Xcode.
#   scripts/release.sh [--xcode] [--internal] [--watch] [--export <folder>] [--yes]
# --export signs the same way and leaves the .ipa in <folder> without uploading it.
# --internal keeps the build to internal testers, so it can never go to App Review, and marks it
# for release flags limited to internal builds.
# VERSION defaults to 1.1. Version 1.0 shipped for iPhone only, so builds with iPad need a later one.
# --watch includes the Apple Watch app.
set -euo pipefail
from=$PWD
cd "$(dirname "$0")/.."

yes= xcode= internal=false export_to= watch=
# Only the flag includes the watch app, whatever the environment says.
unset ZOLVERY_WATCH
while [ $# -gt 0 ]; do
  a=$1
  shift
  case $a in
    --export)
      [ $# -gt 0 ] || { echo "--export needs a folder" >&2; exit 1; }
      export_to=$1
      case $export_to in /*) ;; *) export_to=$from/$export_to ;; esac
      shift
      ;;
    --yes) yes=1 ;;
    --xcode) xcode=1 ;;
    --internal) internal=true ;;
    --watch) watch=1 ;;
    *) echo "Unknown option $a" >&2; exit 1 ;;
  esac
done

if [ "$internal" = true ] && [ -n "$export_to" ]; then
  echo "--internal works only with an upload, which locks the build to internal testing" >&2
  exit 1
fi

team=${APPLE_TEAM_ID:-$(sed -n 's/^ *DEVELOPMENT_TEAM: *//p' project.yml)}
[[ $team =~ ^[A-Z0-9]{10}$ ]] || { echo "The team ID should be 10 letters and digits" >&2; exit 1; }
if [ -z "$xcode" ]; then
  missing=()
  for v in ASC_KEY_ID ASC_ISSUER_ID ASC_PRIVATE_KEY; do
    [ -n "${!v:-}" ] || missing+=("$v")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    echo "Missing settings: ${missing[*]}. See apps/ios/README.md." >&2
    exit 1
  fi
  [[ $ASC_KEY_ID =~ ^[A-Z0-9]{10}$ ]] || { echo "ASC_KEY_ID should be 10 letters and digits" >&2; exit 1; }
  [[ $ASC_PRIVATE_KEY == *"BEGIN PRIVATE KEY"* ]] || { echo "ASC_PRIVATE_KEY should hold the text of the .p8 file" >&2; exit 1; }
fi

build=${BUILD_NUMBER:-$(date -u +%y%m%d%H%M)}
version=${VERSION:-1.1}
[[ $build =~ ^[0-9]+$ && $version =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "Bad version or build number" >&2; exit 1; }

case $version in 0 | 0.* | 1 | 1.0 | 1.0.*)
  echo "Builds with iPad support need a VERSION after 1.0" >&2
  exit 1
esac

name="Zolvery $version ($build)"
if [ -n "$watch" ]; then
  export ZOLVERY_WATCH=1
  name="$name with the Apple Watch app"
fi

channel=
if [ "$internal" = true ]; then
  channel=internal
  name="$name for internal testers only"
fi

destination=upload
[ -z "$export_to" ] || destination=export
if [ -z "$yes" ]; then
  [ -z "$export_to" ] || { echo "Would export a signed $name to $export_to. Add --yes to do it."; exit 0; }
  echo "Would upload $name to TestFlight for team $team. Add --yes to do it."
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
auth=(-allowProvisioningUpdates)
if [ -z "$xcode" ]; then
  key=$work/AuthKey_$ASC_KEY_ID.p8
  (umask 077 && printf '%s\n' "$ASC_PRIVATE_KEY" >"$key")
  auth+=(-authenticationKeyPath "$key" -authenticationKeyID "$ASC_KEY_ID"
    -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi

scripts/archive.sh "$work/Zolvery.xcarchive" "$team" "$build" "$version" "$channel"

cat >"$work/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$destination</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>$team</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>testFlightInternalTestingOnly</key><$internal/>
</dict></plist>
PLIST

xcodebuild -exportArchive -archivePath "$work/Zolvery.xcarchive" -exportOptionsPlist "$work/export.plist" \
  -exportPath "${export_to:-$work/export}" "${auth[@]}"
[ -z "$export_to" ] || { echo "Exported $name to $export_to."; exit 0; }
echo "Uploaded $name to TestFlight."
