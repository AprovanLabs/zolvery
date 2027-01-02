#!/bin/bash
# Builds the Apple Watch app and runs it in a watch simulator against a local server.
# Needs `pnpm build` at the repository root and a watchOS simulator runtime.
#   scripts/watch.sh                       unit and simulator tests
#   scripts/watch.sh <Test>                one simulator test, such as testCrownAims
#   scripts/watch.sh capture               screenshots and clips for the store and demos
#   scripts/watch.sh record <name> <game> <script> [moves|win|win3|run3|run3@6]
#                                          one clean clip that opens inside the game, such as
#                                          record drop four-in-a-row "wait:1 aim wait:0.5 play wait:2" win
#                                          run3@6 starts six moves in and readies three moves.
#                                          The game _table_demo1 is a match with a made-up friend.
#   scripts/watch.sh pick                  only print which simulator it would use
# Results go to out/watch, or to OUT. SIMULATOR names a simulator. MORE lists further games
# to capture. ZOLVERY_FLAGS replaces the flags turned on: matches and mini mode.
# TOUCH=0 leaves scripted touches unmarked. Each clip gets a .json beside it that says
# when things happened.
# The steps a script can take are listed in Watch/Views/WatchLaunch.swift.
set -euo pipefail
out=${OUT:-}
case $out in "" | /*) ;; *) out=$PWD/$out ;; esac
cd "$(dirname "$0")/.."
root=$(cd ../.. && pwd)
mode=${1:-test}
out=${out:-$PWD/out/watch}
id=app.aprovan.zolvery.watchkitapp

sim=${SIMULATOR:-$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
best = None
for runtime, devices in json.load(sys.stdin)["devices"].items():
    m = re.search(r"watchOS-(\d+)-(\d+)", runtime)
    if not m: continue
    for d in devices:
        # App Store Connect asks for the largest Ultra first.
        rank = (int(m[1]), int(m[2]), "Ultra" in d["name"], d["name"])
        if best is None or rank > best[0]: best = (rank, d["udid"])
if best is None: sys.exit("No watch simulator. Install one with: xcodebuild -downloadPlatform watchOS")
print(best[1])')}
if [ "$mode" = pick ]; then echo "$sim"; exit 0; fi
mkdir -p "$out"

free() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
port=$(free)
front=$(free)
origin=http://127.0.0.1:$front
data=$(mktemp -d)
flags=${ZOLVERY_FLAGS:-zolvery-widget-matches,zolvery-mini-mode}
(cd "$root" && ZOLVERY_FLAGS=$flags PORT=$port HOST=127.0.0.1 DATA_DIR=$data ORIGIN=http://127.0.0.1:$port ZOLVERY_DEV=1 \
  ZOLVERY_AI_FAKE=1 PRIVACY_CONTACT=support@example.test OPENROUTER_API_KEY= \
  exec node --max-old-space-size=256 dist/server.mjs) >"$out/server.log" 2>&1 &
server=$!
node scripts/watch-stub.mjs "$front" "http://127.0.0.1:$port" >"$out/stub.log" 2>&1 &
stub=$!
camera=
cleanup() {
  kill $server $stub $camera 2>/dev/null || true
  rm -rf "${data:?}"
}
trap cleanup EXIT

echo "Simulator $sim"
xcrun simctl boot "$sim" 2>/dev/null || true
ZOLVERY_WATCH=1 scripts/project.sh
build=(xcodebuild -project Zolvery.xcodeproj -scheme ZolveryWatch -destination "id=$sim"
  -derivedDataPath build/watch CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=
  ZOLVERY_ORIGIN="$origin")
"${build[@]}" build-for-testing >"$out/build.log" 2>&1 ||
  { grep -E "error:" "$out/build.log" | sort -u | head -40; tail -30 "$out/build.log"; exit 1; }
xcrun simctl bootstatus "$sim" -b >/dev/null
for _ in $(seq 60); do curl -fs "$origin/health" >/dev/null && break; sleep 1; done
curl -fs "$origin/health" >/dev/null || { cat "$out/server.log" >&2; exit 1; }

control() { curl -fsS --max-time 300 -d "$1" "$origin/stub" >/dev/null; }
key=$(curl -fs "$origin/stub" | python3 -c 'import json,sys; print(json.load(sys.stdin)["key"])')

# launch <game or ""> <script> [hold]
launch() {
  xcrun simctl terminate "$sim" "$id" 2>/dev/null || true
  rm -f "$data/done" "$data/done.ready" "$data/done.go"
  local open=()
  [ -z "$1" ] || open=(SIMCTL_CHILD_ZOLVERY_WATCH_OPEN="$1")
  env SIMCTL_CHILD_ZOLVERY_ORIGIN="$origin" SIMCTL_CHILD_ZOLVERY_RESET=1 \
    SIMCTL_CHILD_ZOLVERY_WATCH_GATE=open SIMCTL_CHILD_ZOLVERY_WATCH_KEY="$key" \
    SIMCTL_CHILD_ZOLVERY_WATCH_SCRIPT="$2" SIMCTL_CHILD_ZOLVERY_WATCH_DONE="$data/done" \
    SIMCTL_CHILD_ZOLVERY_WATCH_HOLD="${3:-0}" SIMCTL_CHILD_ZOLVERY_WATCH_TOUCH="${TOUCH:-1}" \
    ${open[@]+"${open[@]}"} xcrun simctl launch "$sim" "$id" >/dev/null
}
await() {
  for _ in $(seq 600); do [ -f "$1" ] && return 0; sleep 0.2; done
  echo "The script didn't finish" >&2
  return 1
}
still() {
  launch "$2" "${3:-wait:0.1}"
  await "$data/done"
  sleep 2
  xcrun simctl io "$sim" screenshot --type=png "$out/$1.png" 2>/dev/null
  echo "Took $1"
}
now() { node -e 'console.log(Date.now() / 1000)'; }
# The camera starts once the game is on screen, and the script once the camera runs.
clip() {
  launch "$2" "$3 wait:0.5" 1
  await "$data/done.ready"
  xcrun simctl io "$sim" recordVideo --codec=h264 --force "$out/$1.mp4" >/dev/null 2>"$data/camera" &
  camera=$!
  for _ in $(seq 100); do grep -q 'Recording started' "$data/camera" && break; sleep 0.1; done
  local began
  began=$(now)
  touch "$data/done.go"
  await "$data/done"
  local ended
  ended=$(now)
  kill -INT "$camera"
  wait "$camera" || true
  camera=
  node -e '
    const fs = require("fs"), [log, game, began, ended, file] = process.argv.slice(1);
    const t = (at) => Math.round((at - began) * 100) / 100;
    const events = JSON.parse(fs.readFileSync(log, "utf8")).filter((e) => e.at >= began)
      .map((e) => ({ ...e, at: t(e.at) }));
    fs.writeFileSync(file, JSON.stringify({ game, length: t(+ended), events }, null, 1));
  ' "$data/done" "$2" "$began" "$ended" "$out/$1.json"
  echo "Recorded $1"
}
prepare() {
  local how=${2:-0}
  case $how in win* | run*) how="\"$how\"" ;; esac
  control "{\"prepare\":{\"$1\":$how}}"
}

case $mode in
  capture | record)
    xcrun simctl install "$sim" build/watch/Build/Products/Debug-watchsimulator/ZolveryWatch.app
    ;;
esac

case $mode in
  record)
    [ $# -ge 4 ] || { echo 'Usage: scripts/watch.sh record <name> <game> <script> [moves|win|win3|run3|run3@6]' >&2; exit 1; }
    case $3 in _table_*) control '{"matches":true}' ;; *) prepare "$3" "${5:-0}" ;; esac
    clip "$2" "$3" "$4"
    ;;
  capture)
    prepare four-in-a-row win4 || prepare four-in-a-row 5
    still four-in-a-row four-in-a-row
    still crown four-in-a-row "crown:2"
    clip clip-four four-in-a-row \
      "wait:0.8 crown:-1 aim wait:0.4 play wait:0.8 aim wait:0.4 play wait:0.8 aim wait:0.4 play wait:0.8 aim wait:0.4 play wait:2"
    prepare tic-tac-toe win
    still won tic-tac-toe "tap"
    prepare tic-tac-toe win3
    clip clip-three tic-tac-toe "wait:0.8 tap wait:0.7 tap wait:0.7 tap wait:2"
    prepare tic-tac-toe 1
    still tic-tac-toe tic-tac-toe
    clip clip-list four-in-a-row "wait:1 back wait:1.8 open:tic-tac-toe wait:1.5"
    still list ""
    offered=$(curl -fs -d '{"games":true}' "$origin/stub" |
      python3 -c 'import json,sys; print(" ".join(json.load(sys.stdin)["games"]))')
    for g in ${MORE:-ones-and-fives royal-game-of-ur}; do
      case " $offered " in *" $g "*) ;; *) continue ;; esac
      prepare "$g" run3@4 || prepare "$g" run2 || continue
      still "$g" "$g"
      clip "clip-$g" "$g" "wait:0.8 tap wait:0.8 tap wait:0.8 tap wait:1.5"
    done
    curl -fs "$origin/stub" | sed 's/"key":"[^"]*",//' >"$out/room.json"
    control '{"reset":true,"matches":true}'
    still matches ""
    still match _table_demo1
    still waiting _table_demo2
    clip clip-match _table_demo1 "wait:0.8 tap:2 wait:1.2 look wait:0.8 tap:2 wait:1.2 look wait:1.2"
    ;;
  *)
    only=ZolveryWatchUITests
    [ "$mode" = test ] || only=ZolveryWatchUITests/WatchUITests/$mode
    rm -rf "$out/test.xcresult" "$out/again.xcresult" "$out/again.log" "$out/crash.log"
    # The first game and the first launch are slow on a fresh machine. Opening a game
    # tells the stub how much room there is, and it keeps these games for the tests.
    xcrun simctl install "$sim" build/watch/Build/Products/Debug-watchsimulator/ZolveryWatch.app
    launch four-in-a-row "wait:1" || true
    await "$data/done" || true
    xcrun simctl terminate "$sim" "$id" 2>/dev/null || true
    control '{"reuse":true}'
    prepare four-in-a-row 4 || true
    prepare tic-tac-toe win || true
    control '{"reset":true}'
    # drive <name> <-only-testing...>
    drive() {
      local name=$1
      shift
      status=0
      TEST_RUNNER_ZOLVERY_ORIGIN=$origin TEST_RUNNER_ZOLVERY_SHOTS=$out \
        "${build[@]}" test-without-building "$@" -resultBundlePath "$out/$name.xcresult" \
        -parallel-testing-enabled NO -collect-test-diagnostics never \
        -test-timeouts-enabled YES -default-test-execution-time-allowance 300 >"$out/$name.log" 2>&1 || status=$?
      grep -E "error:|WATCH ROOM|Test Case .*(passed|failed|skipped)|Executed [0-9]+ tests|\*\* .* \*\*" \
        "$out/$name.log" | awk '!seen[$0]++' || true
    }
    touch "$data/began"
    drive test -only-testing:"$only"
    last=test
    if [ $status -ne 0 ]; then
      find ~/Library/Logs/DiagnosticReports -name 'ZolveryWatch*' -newer "$data/began" -exec cat {} + \
        >"$out/crash.log" 2>/dev/null || true
      # Watch simulators on busy machines drop launches and taps. Failed tests get one more
      # try in a run of their own, since Xcode's immediate retry often can't launch the app.
      again=()
      for t in $(sed -nE "s/^Test Case '-\[ZolveryWatchUITests\.WatchUITests (test[A-Za-z0-9]+)\]' failed.*/\1/p" "$out/test.log" | sort -u); do
        again+=(-only-testing:"ZolveryWatchUITests/WatchUITests/$t")
      done
      if [ ${#again[@]} -gt 0 ]; then
        echo "Trying again: ${again[*]}"
        xcrun simctl bootstatus "$sim" -b >/dev/null || true
        xcrun simctl install "$sim" build/watch/Build/Products/Debug-watchsimulator/ZolveryWatch.app || true
        drive again "${again[@]}"
        last=again
        grep -qE "^Test Case .* passed" "$out/again.log" || status=1
      fi
    fi
    [ $status -eq 0 ] || tail -40 "$out/$last.log"
    if [ "$mode" = test ]; then
      # The watch's logic is tested inside the iPhone app.
      phone=$(env -u SIMULATOR scripts/test.sh pick)
      TEST_RUNNER_ZOLVERY_ORIGIN=$origin xcodebuild test -project Zolvery.xcodeproj -scheme Zolvery -destination "id=$phone" \
        -derivedDataPath build/watch -only-testing:ZolveryTests/WatchTests \
        -parallel-testing-enabled NO -collect-test-diagnostics never \
        CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= ZOLVERY_ORIGIN="$origin" \
        >"$out/unit.log" 2>&1 || status=$?
      grep -E "error:|Executed [0-9]+ tests|\*\* .* \*\*" "$out/unit.log" | awk '!seen[$0]++' || true
    fi
    exit $status
    ;;
esac
