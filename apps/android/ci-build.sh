#!/usr/bin/env bash
# Builds the app for .github/workflows/android.yml and leaves one file in out/.
#   ci-build.sh apk      Signed APK to install directly. BUILD numbers it.
#   ci-build.sh release  Signed bundle for Google Play.
#   ci-build.sh debug    APK signed with a throwaway debug key.
# Writes FILE, PACKAGE, VERSION, and FINGERPRINT to $GITHUB_ENV when set.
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

case $kind in
  apk)
    # Android installs an update only over an equal or lower version code.
    if [ -n "${BUILD:-}" ]; then
      [[ $BUILD =~ ^[0-9]+$ ]] || fail "BUILD must be a number"
      [ -n "${ANDROID_VERSION_CODE:-}" ] || code=$((code + BUILD))
      [ -n "${ANDROID_VERSION_NAME:-}" ] || name="$name-test.$BUILD"
    fi
    task=assembleRelease built=apk/release/app-release.apk file="zolvery-$name.apk"
    ;;
  release) task=bundleRelease built=bundle/release/app-release.aab file="zolvery-$name-$code.aab" ;;
  debug) task=assembleDebug built=apk/debug/app-debug.apk file="zolvery-$name-$code-debug.apk" ;;
  *) fail "Unknown build type: $kind" ;;
esac
export ANDROID_VERSION_CODE=$code ANDROID_VERSION_NAME=$name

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

./gradlew --no-daemon "$task"
rm -rf out
mkdir out
cp "app/build/outputs/$built" "out/$file"

if [ "$kind" = release ]; then
  fp=$(keytool -printcert -jarfile "out/$file" | awk '/SHA256:/{print $2}')
else
  tools=$(ls -d "${ANDROID_HOME:?}"/build-tools/* | sort -V | tail -1)
  certs=$("$tools/apksigner" verify --print-certs "out/$file") || fail "The APK's signature doesn't verify"
  fp=$(sed -n 's/.*certificate SHA-256 digest: //p' <<<"$certs" | head -1 | tr a-f A-F | sed 's/../&:/g;s/:$//')
  badging=$("$tools/aapt2" dump badging "out/$file")
  grep -q "^package: name='$package' versionCode='$code'" <<<"$badging" ||
    fail "The APK isn't $package with version code $code"
fi
[ -n "$fp" ] || fail "$file is not signed"
[ "$kind" = debug ] || [ "$fp" = "$expected" ] || fail "$file is signed with another key"

echo "Built out/$file ($package, version $name, code $code)"
echo "Certificate SHA-256: $fp"
if [ -n "${GITHUB_ENV:-}" ]; then
  printf 'FILE=%s\nPACKAGE=%s\nVERSION=%s (%s)\nFINGERPRINT=%s\n' "$file" "$package" "$name" "$code" "$fp" >>"$GITHUB_ENV"
fi
