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

# Preserve file-based secrets passed by a service manager. Database secret
# files are resolved by the app and DB tools, including from server/.env.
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

mkdir -p .tmp data
export NODE_ENV=production
node db/init.js
exec node app.js --prod
