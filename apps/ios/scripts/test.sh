#!/bin/bash
# Builds for the simulator and runs the tests against a local server.
# Needs `pnpm build` at the repository root first. Results go to out/.
#   scripts/test.sh            unit and simulator tests
#   scripts/test.sh <Test>     only one test class or method, such as AppTests
#   scripts/test.sh messages   only the exploratory run inside the Messages app
#   scripts/test.sh widget     only the run that adds the widget to the Home Screen
#   scripts/test.sh ipad       only the tests for an iPad, on an iPad simulator
#   scripts/test.sh pick       only print which simulator it would use
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(cd ../.. && pwd)
# Any free port, since another program may hold the usual one.
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
origin=http://127.0.0.1:$port
mode=${1:-chat}
pick=$mode
mode=${mode%%/*}
kind=iPhone
[ "$mode" != ipad ] || kind=iPad
sim=${SIMULATOR:-$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
kind = sys.argv[1]
best = None
for runtime, devices in json.load(sys.stdin)["devices"].items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m: continue
    for d in devices:
        if not d["name"].startswith(kind): continue
        rank = (int(m[1]), int(m[2]), bool(re.fullmatch(r"iPhone \d+", d["name"])))
        if best is None or rank > best[0]: best = (rank, d["udid"])
if best is None: sys.exit(f"No {kind} simulator")
print(best[1])' "$kind")}
# `pick` only names the simulator, so CI can boot it early.
if [ "$mode" = pick ]; then echo "$sim"; exit 0; fi
mkdir -p out/shots

scripts/project.sh

echo "Simulator $sim"
xcrun simctl boot "$sim" 2>/dev/null || true
xcrun simctl bootstatus "$sim" -b >/dev/null
xcrun simctl status_bar "$sim" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 || true
xcrun simctl uninstall "$sim" app.aprovan.zolvery 2>/dev/null || true

data=$(mktemp -d)
(cd "$root" && PORT=$port HOST=127.0.0.1 DATA_DIR=$data ORIGIN=$origin ZOLVERY_DEV=1 ZOLVERY_AI_FAKE=1 \
  APPLE_TEAM_ID=L372MAKSL2 PRIVACY_CONTACT=support@example.test \
  OPENROUTER_API_KEY= exec node --max-old-space-size=96 dist/server.mjs) >"out/server-$mode.log" 2>&1 &
server=$!
notes=
handoff=
trap 'kill $server $notes $handoff 2>/dev/null || true; rm -rf "${data:?}"' EXIT
for _ in $(seq 60); do
  kill -0 $server 2>/dev/null || break
  curl -fs "$origin/health" >/dev/null && break
  sleep 1
done
{ kill -0 $server 2>/dev/null && curl -fs "$origin/health" >/dev/null; } || { cat "out/server-$mode.log" >&2; exit 1; }

terms=$(curl -fs "$origin/api/app/catalog" | python3 -c 'import json,sys; print(json.load(sys.stdin)["terms"])') ||
  { echo "The server has no app catalog. Run pnpm build again." >&2; exit 1; }
export TEST_RUNNER_ZOLVERY_ORIGIN=$origin TEST_RUNNER_ZOLVERY_SHOTS=$PWD/out/shots TEST_RUNNER_ZOLVERY_TERMS=$terms
# A second address for the same server, where sign-in goes through the system sheet.
side=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
node scripts/handoff-proxy.mjs "$side" "$origin" >"out/handoff-$mode.log" 2>&1 &
handoff=$!
export TEST_RUNNER_ZOLVERY_HANDOFF=http://127.0.0.1:$side
only=(-skip-testing:ZolveryUITests/MessagesTests -skip-testing:ZolveryUITests/WidgetUITests -skip-testing:ZolveryUITests/PadUITests)
case $pick in
  chat | messages) ;;
  widget)
    export TEST_RUNNER_ZOLVERY_WIDGET=1
    only=(-only-testing:ZolveryUITests/WidgetUITests)
    ;;
  ipad) only=(-only-testing:ZolveryTests/PadTests -only-testing:ZolveryUITests/PadUITests) ;;
  *) only=(-only-testing:"ZolveryUITests/$pick") ;;
esac
if [ "$mode" = messages ]; then
  export TEST_RUNNER_ZOLVERY_MESSAGES=1
  only=(-only-testing:ZolveryUITests/MessagesTests)
  rm -f out/shots/messages-*
  # The extension's test notes, such as whether Messages accepted a send.
  xcrun simctl spawn "$sim" log stream --style compact \
    --predicate 'subsystem == "app.aprovan.zolvery"' >out/messages-notes.log 2>&1 &
  notes=$!
fi

rm -rf "out/$mode.xcresult"
status=0
# Ad hoc signing keeps the keychain entitlement the shared session needs.
xcodebuild test -project Zolvery.xcodeproj -scheme Zolvery -destination "id=$sim" \
  -derivedDataPath build/derived -resultBundlePath "out/$mode.xcresult" \
  -parallel-testing-enabled NO -collect-test-diagnostics never \
  -test-timeouts-enabled YES -default-test-execution-time-allowance 420 \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= ZOLVERY_ORIGIN="$origin" \
  "${only[@]}" >"out/$mode.log" 2>&1 || status=$?
grep -E "error:|Test Case .*(passed|failed|skipped)|Executed [0-9]+ tests|\*\* .* \*\*" "out/$mode.log" | grep -v '^ ' | awk '!seen[$0]++' | tail -150 || true
[ -z "$notes" ] || grep '\[zolvery\]' out/messages-notes.log || true
[ -z "$notes" ] || cat out/shots/messages-outcome.txt 2>/dev/null || true
[ $status -eq 0 ] || tail -40 "out/$mode.log"
exit $status
