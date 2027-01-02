#!/usr/bin/env bash
# Builds the app for .github/workflows/android.yml and leaves the result in out/.
#   ci-build.sh apk      Signed APK to install directly.
#   ci-build.sh release  Signed bundle for Google Play.
#   ci-build.sh both     Both of those, with one version code.
#   ci-build.sh internal Signed bundle for Play's internal testing track alone. Never promote it.
#   ci-build.sh debug    APK signed with a throwaway debug key.
# BUILD numbers signed builds. Writes FILE, BUNDLE, VERSION, and FINGERPRINT to $GITHUB_ENV when set.
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo "::error::$*" >&2; exit 1; }
manifest() { jq -r ".$1" twa-manifest.json; }

kind=${1:-apk}
code=${ANDROID_VERSION_CODE:-}
name=${ANDROID_VERSION_NAME:-}
host=${ANDROID_HOST:-}
[[ -z $code || $code =~ ^[0-9]+$ ]] || fail "version_code must be a number"
[[ -z $name || $name =~ ^[0-9A-Za-z._-]+$ ]] || fail "version_name has unsupported characters"
[[ -z $host || $host =~ ^[a-z0-9.-]+$ ]] || fail "host must be a bare hostname"
[[ -z $host || $kind == debug ]] || fail "host works only with the debug build type"

code=${code:-$(manifest appVersionCode)}
name=${name:-$(manifest appVersionName)}
package=$(manifest packageId)

# Android and Google Play take an update only with a higher version code.
if [ -n "${BUILD:-}" ] && [ "$kind" != debug ]; then
  [[ $BUILD =~ ^[0-9]+$ ]] || fail "BUILD must be a number"
  [ -n "${ANDROID_VERSION_CODE:-}" ] || code=$((code + BUILD))
fi

export ANDROID_VERSION_CODE=$code ANDROID_VERSION_NAME=$name
base="zolvery-$name-$code"
apk= bundle= variant=release
case $kind in
  apk) apk="$base.apk" ;;
  release) bundle="$base.aab" ;;
  both) apk="$base.apk" bundle="$base.aab" ;;
  # The internal build type ends the version name this way too.
  internal) variant=internal name="$name-internal" bundle="zolvery-$name-$code.aab" ;;
  debug) apk="$base-debug.apk" variant=debug ;;
  *) fail "Unknown build type: $kind" ;;
esac

work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT

if [ "$kind" != debug ]; then
  missing=()
  [ -n "${RELEASE_KEYSTORE:-}" ] || missing+=(RELEASE_KEYSTORE)
  [ -n "${KEYSTORE_PASSWORD:-}" ] || missing+=(RELEASE_KEYSTORE_PASSWORD)
  [ -n "${KEY_ALIAS:-}" ] || missing+=(RELEASE_KEYSTORE_ALIAS)
  [ -n "${KEY_PASSWORD:-}" ] || missing+=(RELEASE_KEYSTORE_ALIAS_PASSWORD)
  [ ${#missing[@]} -eq 0 ] || fail "Missing repository secrets: ${missing[*]}. See apps/android/README.md."
  export KEYSTORE_FILE="$work/release.jks"
  (umask 077 && printf '%s' "$RELEASE_KEYSTORE" | tr -d ' \r\n\t' | base64 -d >"$KEYSTORE_FILE") ||
    fail "RELEASE_KEYSTORE is not valid base64"
  unset RELEASE_KEYSTORE
  expected=$(keytool -list -v -keystore "$KEYSTORE_FILE" -storepass:env KEYSTORE_PASSWORD -alias "$KEY_ALIAS" |
    awk '/SHA256:/{print $2}') || fail "The keystore doesn't open with these secrets"
  [ -n "$expected" ] || fail "The keystore has no certificate under that alias"
fi

tasks=(testDebugUnitTest)
[ -z "$apk" ] || tasks+=("assemble${variant^}")
[ -z "$bundle" ] || tasks+=("bundle${variant^}")
./gradlew --no-daemon "${tasks[@]}"
rm -rf out
mkdir out

check() { # file, fingerprint
  [ -n "$2" ] || fail "$1 is not signed"
  [ "$kind" = debug ] || [ "$2" = "$expected" ] || fail "$1 is signed with another key"
}

if [ -n "$apk" ]; then
  cp "app/build/outputs/apk/$variant/app-$variant.apk" "out/$apk"
  tools=$(ls -d "${ANDROID_HOME:?}"/build-tools/* | sort -V | tail -1)
  certs=$("$tools/apksigner" verify --print-certs "out/$apk") || fail "The APK's signature doesn't verify"
  fp=$(sed -n 's/.*certificate SHA-256 digest: //p' <<<"$certs" | head -1 | tr a-f A-F | sed 's/../&:/g;s/:$//')
  badging=$("$tools/aapt2" dump badging "out/$apk")
  grep -q "^package: name='$package' versionCode='$code'" <<<"$badging" ||
    fail "The APK isn't $package with version code $code"
  check "$apk" "$fp"
  echo "Built out/$apk ($package, version $name, code $code)"
fi
if [ -n "$bundle" ]; then
  cp "app/build/outputs/bundle/$variant/app-$variant.aab" "out/$bundle"
  fp=$(keytool -printcert -jarfile "out/$bundle" | awk '/SHA256:/{print $2}')
  check "$bundle" "$fp"
  echo "Built out/$bundle ($package, code $code)"
fi

echo "Certificate SHA-256: $fp"
if [ -n "${GITHUB_ENV:-}" ]; then
  out=${apk:-$bundle}
  # BUNDLE is the second file, when there are two.
  [ -n "$apk" ] || bundle=
  printf 'FILE=%s\nBUNDLE=%s\nVERSION=%s (%s)\nFINGERPRINT=%s\n' \
    "$out" "$bundle" "$name" "$code" "$fp" >>"$GITHUB_ENV"
fi
