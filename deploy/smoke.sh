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

cleanup() {
  status=$?
  [ "$status" = 0 ] || docker compose logs --no-color --tail 50 >&2 || true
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
peak() { echo "Peak memory: $(($(inside cat /sys/fs/cgroup/memory.peak) / 1048576)) MB"; }

docker network create "$ZOLVERY_NETWORK" >/dev/null
docker compose up -d --wait

id=$(docker compose ps -q zolvery)
[ "$(inside id -u)" = 1000 ] || fail "runs as the wrong user"
[ "$(inside cat /sys/fs/cgroup/memory.max)" = $((200 * 1048576)) ] || fail "no memory cap"
[ "$(inside cat /sys/fs/cgroup/cpu.max)" != "max 100000" ] || fail "no CPU cap"
if inside touch /app/x 2>/dev/null; then fail "the image is writable"; fi
grep -q 'NoNewPrivs:[[:space:]]*1' <(inside cat /proc/self/status) || fail "privileges can grow"
echo "Idle memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$id")"

inside node --input-type=module - seed <"$dir/smoke.mjs"
client site
read -r game slug match version < <(client publish)
[ -n "${version:-}" ] || fail "publishing failed"
client live "$slug"
client load "$slug"
peak
[ "$(docker inspect -f '{{.RestartCount}} {{.State.OOMKilled}}' "$id")" = "0 false" ] ||
  fail "the server died under load"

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
