#!/bin/bash
# Builds the widget demo, tests it against a local server, and leaves it running in the simulator.
# Needs `pnpm build` at the repository root first. Stop the server with Ctrl-C.
#   scripts/run.sh          test, then install and open the demo
#   scripts/run.sh test     only test
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(cd ../.. && pwd)
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
origin=http://127.0.0.1:$port
sim=${SIMULATOR:-$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
best = None
for runtime, devices in json.load(sys.stdin)["devices"].items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m: continue
    for d in devices:
        if not d["name"].startswith("iPhone"): continue
        rank = (int(m[1]), int(m[2]), bool(re.fullmatch(r"iPhone \d+", d["name"])))
        if best is None or rank > best[0]: best = (rank, d["udid"])
print(best[1])')}
mkdir -p build out

gen=$(command -v xcodegen || true)
if [ -z "$gen" ]; then
  gen=build/xcodegen/bin/xcodegen
  if [ ! -x "$gen" ]; then
    curl -fsSL -o build/xcodegen.zip https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
    echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  build/xcodegen.zip" | shasum -a 256 -c -
    unzip -qo build/xcodegen.zip -d build
  fi
fi
"$gen" generate --quiet

data=$(mktemp -d)
(cd "$root" && PORT=$port HOST=127.0.0.1 DATA_DIR=$data ORIGIN=$origin ZOLVERY_DEV=1 \
  OPENROUTER_API_KEY= exec node --max-old-space-size=96 dist/server.mjs) >out/server.log 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true; rm -rf "${data:?}"' EXIT
for _ in $(seq 60); do
  kill -0 $server 2>/dev/null || break
  curl -fs "$origin/health" >/dev/null && break
  sleep 1
done
curl -fs "$origin/api/widgets" >/dev/null || { cat out/server.log >&2; echo "The server has no widgets. Run pnpm build again." >&2; exit 1; }

xcrun simctl boot "$sim" 2>/dev/null || true
xcrun simctl bootstatus "$sim" -b >/dev/null
xcrun simctl uninstall "$sim" app.aprovan.zolvery.widgetdemo 2>/dev/null || true

status=0
TEST_RUNNER_ZOLVERY_ORIGIN=$origin xcodebuild test -project WidgetDemo.xcodeproj -scheme WidgetDemo \
  -destination "id=$sim" -derivedDataPath build/derived \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= ZOLVERY_ORIGIN="$origin" \
  >out/test.log 2>&1 || status=$?
grep -E "error:|Test Case .*(passed|failed|skipped)|\*\* .* \*\*" out/test.log | awk '!seen[$0]++' | tail -60 || true
[ $status -eq 0 ] || { tail -40 out/test.log; exit $status; }
[ "${1:-}" != test ] || exit 0

xcrun simctl install "$sim" build/derived/Build/Products/Debug-iphonesimulator/WidgetDemo.app
xcrun simctl launch "$sim" app.aprovan.zolvery.widgetdemo
open -a Simulator || true
echo "The demo is running against $origin. Add the widget from the Home Screen. Ctrl-C stops the server."
wait $server
