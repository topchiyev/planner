#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == -h || "${1:-}" == --help ]]; then
  echo "Usage: $0 (starts Planner in the foreground using server/.env and the environment)"
  exit 0
fi
if (( $# != 0 )); then
  echo "Usage: $0" >&2
  exit 2
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/server"

if ! runtime=$(node -p 'process.platform + "-" + process.arch + " " + process.versions.modules' 2>/dev/null); then
  echo "Running Planner requires Node.js 24 or newer." >&2
  exit 1
fi
if [[ ! -f .planner-build || "$(<.planner-build)" != "$runtime" || ! -d node_modules ||
  ! -f views/index.ejs || ! -d public/assets ]]; then
  echo "No usable Planner build for this Node.js runtime. Run ./build.sh from the repository root first." >&2
  exit 1
fi

# Preserve file-based secrets passed by a service manager. The app and DB
# tools read MONGODB_URI__FILE directly, including from server/.env.
load_secret() {
  local name=$1 file=${1}__FILE value
  if [[ -z "${!name:-}" && -n "${!file:-}" ]]; then
    if ! value=$(head -n 1 -- "${!file}" | tr -d '\r\n'); then
      echo "Could not read the file configured by $file." >&2
      exit 1
    fi
    export "$name=$value"
  fi
}

for secret in SECRET_KEY DEFAULT_ADMIN_PASSWORD S3_SECRET_ACCESS_KEY SMTP_PASSWORD; do
  load_secret "$secret"
done

# Hold the same lifecycle lock as the migrator until this Planner exits.
if ! (umask 077; set -o noclobber; printf '%s\n' "$$" > .planner-lifecycle.lock) 2>/dev/null; then
  echo 'Planner already owns the lifecycle lock. Stop it normally before starting another process.' >&2
  exit 1
fi
trap 'rm -f -- .planner-lifecycle.lock' EXIT
if [[ -e .planner-migration && ! -f .planner-migration/committed ]]; then
  echo 'Planner has an incomplete migration. Use the documented migration recovery procedure.' >&2
  exit 1
fi

child=
stop() {
  if [[ -n "$child" ]]; then
    kill -TERM "$child" 2>/dev/null || true
    wait "$child" || true
  fi
  exit 143
}
trap stop TERM INT HUP
mkdir -p .tmp data
export NODE_ENV=production
node db/init.js &
child=$!
wait "$child"
node app.js --prod &
child=$!
wait "$child"
