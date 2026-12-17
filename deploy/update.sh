#!/usr/bin/env bash
# Pulls main, builds, and restarts the server when something changed. Runs as foundrycalc (systemd timer).
#   --build-only   build the current checkout, no git pull, no restart (used by setup.sh)
#   --force        build and restart even when nothing changed
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "${1:-}" != "--build-only" ]]; then
  git fetch --quiet origin main
  if [[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" && "${1:-}" != "--force" ]]; then exit 0; fi
  git reset --quiet --hard origin/main
fi

echo "Building $(git rev-parse --short HEAD)"
npm ci --no-audit --no-fund --loglevel=error
npm run --silent build:groups
npm ci --prefix server --omit=dev --no-audit --no-fund --loglevel=error
# Swap the build in at once, so the running server never serves half a build.
rm -rf dist-live.old
[[ -d dist-live ]] && mv dist-live dist-live.old
mv dist-groups dist-live
rm -rf dist-live.old

if [[ "${1:-}" != "--build-only" ]]; then
  # systemd (Restart=always) starts the server again with the new code.
  pid=$(systemctl show -p MainPID --value foundry-calc.service)
  [[ "$pid" -gt 0 ]] && kill -TERM "$pid"
fi
echo "Done"
