#!/bin/bash
# Writes Zolvery.xcodeproj from project.yml, fetching a pinned XcodeGen if none is installed.
# ZOLVERY_WATCH=1 adds the Apple Watch app from watch.yml.
set -euo pipefail
cd "$(dirname "$0")/.."
gen=$(command -v xcodegen || true)
if [ -z "$gen" ]; then
  gen=build/xcodegen/bin/xcodegen
  if [ ! -x "$gen" ]; then
    mkdir -p build
    curl -fsSL -o build/xcodegen.zip https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
    echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  build/xcodegen.zip" | shasum -a 256 -c -
    unzip -qo build/xcodegen.zip -d build
  fi
fi
spec=project.yml
[ "${ZOLVERY_WATCH:-}" != 1 ] || spec=watch.yml
"$gen" generate --quiet --spec "$spec"
