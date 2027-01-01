#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
while read -r dir; do
  name=demo
  if [[ -d "cdk.out/$dir/agents" ]]; then name=agent; fi
  docker build --platform linux/amd64 -t "daymark-cdk-${name}:local" "cdk.out/$dir"
done < <(node -e 'for (const image of Object.values(require("./cdk.out/DaymarkPilot.assets.json").dockerImages)) console.log(image.source.directory)')

for role in product qa automation; do
  docker run --platform linux/amd64 --rm --read-only --network none \
    -e TSX_DISABLE_CACHE=1 -e ROLE="$role" \
    --mount "type=bind,source=$PWD/test/offline.mjs,target=/offline.mjs,readonly" \
    --entrypoint node daymark-cdk-agent:local --import /offline.mjs --import tsx infra/src/worker.mts
done

if diagnostic=$(docker run --platform linux/amd64 --rm --read-only --network none \
  -e TSX_DISABLE_CACHE=1 -e ROLE=qa -e DAYMARK_FIXTURE_INVALID_COVERAGE=1 \
  --mount "type=bind,source=$PWD/test/offline.mjs,target=/offline.mjs,readonly" \
  --entrypoint node daymark-cdk-agent:local --import /offline.mjs --import tsx infra/src/worker.mts 2>&1); then
  echo "The invalid QA report unexpectedly passed" >&2
  exit 1
fi
echo "$diagnostic" | node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const output = readFileSync(0, "utf8");
  const line = output.split("\n").find(entry => entry.startsWith("{\"event\":\"daymark.worker.failed\""));
  assert.ok(line, "Missing worker diagnostic");
  assert.deepEqual(JSON.parse(line), {
    event: "daymark.worker.failed", stage: "output_validation", reason: "invalid_coverage_mapping",
    role: "qa", jobId: "a".repeat(64),
  });
  assert.ok(!output.includes("private fixture text"));
  console.log("Invalid QA coverage diagnostic verified");
'

db=$(docker run --rm -d --network none -e POSTGRES_USER=daymark -e POSTGRES_DB=daymark \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine postgres -c listen_addresses=127.0.0.1)
cleanup() {
  if [[ -n "${web:-}" ]]; then docker stop -t 3 "$web" >/dev/null || true; fi
  docker stop -t 3 "$db" >/dev/null
}
trap cleanup EXIT
for attempt in {1..30}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U daymark; then break; fi
  sleep 1
done
web=$(docker run --platform linux/amd64 --rm -d --network "container:$db" daymark-cdk-demo:local)
for attempt in {1..30}; do
  if docker logs "$web" 2>&1 | grep -q 'smoke test passed'; then
    docker logs "$web"
    exit 0
  fi
  sleep 1
done
docker logs "$web"
exit 1
