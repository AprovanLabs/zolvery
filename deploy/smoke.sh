#!/usr/bin/env bash
# Builds the image and exercises it under the Compose limits, including backup and restore.
#   deploy/smoke.sh [image]   Pass an image to skip the build.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
image=${1:-}
if [ -z "$image" ]; then
  image=zolvery:smoke
  docker build -f "$here/Dockerfile" -t "$image" "$here/.."
fi

dir=$(mktemp -d)
export COMPOSE_PROJECT_NAME=zolvery-smoke-$$ ZOLVERY_IMAGE=$image
export ZOLVERY_NETWORK=$COMPOSE_PROJECT_NAME
cp "$here/compose.yml" "$here/backup.sh" "$dir/"
chmod 755 "$dir"
cp "$here/smoke.mjs" "$dir/"
chmod 644 "$dir/smoke.mjs"
cat >"$dir/zolvery.env" <<EOF
ORIGIN=https://smoke.zolvery.test
ANDROID_CERT_SHA256=$(printf 'AB:%.0s' $(seq 31))AB
EOF
cd "$dir"

# Most memory the server's processes may hold, in MB. Leaves room under the 200 MB cap.
limit=165
id=
started=$(date +%s)

cleanup() {
  status=$?
  if [ "$status" != 0 ]; then
    [ -z "$id" ] || diagnose >&2 || true
    docker compose logs --no-color --tail 50 >&2 || true
  fi
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  docker network rm "$ZOLVERY_NETWORK" >/dev/null 2>&1 || true
  rm -rf "$dir"
  exit "$status"
}
trap cleanup EXIT

fail() { echo "smoke: $*" >&2; exit 1; }
client() {
  docker run --rm -i --network "$ZOLVERY_NETWORK" "$image" node --input-type=module - "$@" <"$dir/smoke.mjs"
}
inside() { docker compose exec -T zolvery "$@"; }

# The kernel keeps no peak of `anon`, the memory processes hold. `memory.peak`
# also counts file cache, which the kernel gives back. So a small shell inside
# the container samples `anon` and reports each new high and memory event here,
# where they outlive a restart.
watch='
cg=/sys/fs/cgroup
exec 3<> <(:)
top=0 seen=
while [ ! -e /tmp/smoke-watched ]; do
  read -r _ anon <"$cg/memory.stat"
  mapfile -t events <"$cg/memory.events"
  if [ "$anon" -gt "$top" ] || [ "${events[*]}" != "$seen" ]; then
    [ "$anon" -le "$top" ] || top=$anon
    seen=${events[*]}
    echo "$top $seen"
  fi
  read -r -t 0.05 -u 3 _ || true
done
'
sample() { tail -n 1 "$dir/memory" 2>/dev/null || true; }
mb() { echo $(($1 / 1048576)); }
state() {
  docker inspect -f 'status={{.State.Status}} restarts={{.RestartCount}} oom_killed={{.State.OOMKilled}} exit={{.State.ExitCode}}' "$id"
}
diagnose() {
  # Docker may not have noticed the exit yet.
  sleep 1
  echo "smoke: server $(state)"
  # A restart clears OOMKilled and the cgroup's counters. Docker's events remain.
  local ooms
  ooms=$(docker events --since "$started" --until "$(date +%s)" --filter "container=$id" \
    --filter event=oom --format '{{.Action}}' | wc -l)
  echo "smoke: out-of-memory events: $((ooms + 0))"
  local last
  last=$(sample)
  [ -z "$last" ] || echo "smoke: before failing, peak memory $(mb "${last%% *}") MB; memory.events: ${last#* }"
  echo "smoke: memory.events now: $(inside cat /sys/fs/cgroup/memory.events 2>/dev/null | tr '\n' ' ')"
}

docker network create "$ZOLVERY_NETWORK" >/dev/null
docker compose up -d --wait || {
  id=$(docker compose ps -aq zolvery || true)
  exit 1
}

id=$(docker compose ps -q zolvery)
[ "$(inside id -u)" = 1000 ] || fail "runs as the wrong user"
[ "$(inside cat /sys/fs/cgroup/memory.max)" = $((200 * 1048576)) ] || fail "no memory cap"
[ "$(inside cat /sys/fs/cgroup/cpu.max)" != "max 100000" ] || fail "no CPU cap"
if inside touch /app/x 2>/dev/null; then fail "the image is writable"; fi
grep -q 'NoNewPrivs:[[:space:]]*1' <(inside cat /proc/self/status) || fail "privileges can grow"
echo "Idle memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$id")"

[ "$(inside head -c 5 /sys/fs/cgroup/memory.stat)" = "anon " ] || fail "no anon in memory.stat"
inside bash -c "$watch" </dev/null >"$dir/memory" 2>/dev/null &
watcher=$!

inside node --input-type=module - tiles <"$dir/smoke.mjs"
inside node --input-type=module - seed <"$dir/smoke.mjs"
client site
read -r game slug match version < <(client publish)
[ -n "${version:-}" ] || fail "publishing failed"
client live "$slug"
client load "$slug"
[ "$(docker inspect -f '{{.RestartCount}} {{.State.OOMKilled}}' "$id")" = "0 false" ] ||
  fail "the server died under load"
kill -0 "$watcher" 2>/dev/null || fail "memory sampling stopped early"
inside touch /tmp/smoke-watched
wait "$watcher" || true
inside rm /tmp/smoke-watched
last=$(sample)
[ -n "$last" ] || fail "no memory samples"
peak=$(mb "${last%% *}")
cached=$(mb "$(inside cat /sys/fs/cgroup/memory.peak)")
echo "Peak memory: $peak MB (limit $limit MB; $cached MB counting file cache)"
[ "$peak" -le "$limit" ] || fail "the server used more than $limit MB"

inside zolvery-backup migrate || fail "zolvery-backup migrate failed"
./backup.sh create "$dir/saved.tar.gz"
tar -tzf "$dir/saved.tar.gz" | grep -c '^data/published/' >/dev/null || fail "stored files are missing"
if docker compose run --rm -T zolvery zolvery-backup restore --yes <"$dir/saved.tar.gz" 2>/dev/null; then
  fail "restored under a running server"
fi

client remove "$game" "$slug"
inside node --input-type=module - forget <"$dir/smoke.mjs"
./backup.sh restore "$dir/saved.tar.gz"
./backup.sh restore "$dir/saved.tar.gz" --yes
client restored "$game" "$slug" "$match" "$version"
echo "Smoke test passed"
