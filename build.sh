#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: $0 [platform]"
  echo "Build on the target machine. Platform is Node.js OS-architecture (e.g. linux-x64 or darwin-arm64)."
  echo "Omit it to use the current platform."
}

if [[ "${1:-}" == -h || "${1:-}" == --help ]]; then
  usage
  exit 0
fi
if (( $# > 1 )); then
  usage >&2
  exit 2
fi

if ! command -v npm >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)' 2>/dev/null; then
  echo "Building Planner requires Node.js 24 or newer and npm." >&2
  exit 1
fi

platform=$(node -p 'process.platform + "-" + process.arch')
target=${1:-$platform}
if [[ "$target" != "$platform" ]]; then
  echo "Requested $target, but this Node.js runs on $platform. Build on the target platform; cross-building is not supported." >&2
  exit 1
fi
case "$platform" in
  linux-*|darwin-*) ;;
  *) echo "Planner build.sh supports Linux and macOS, not $platform." >&2; exit 1 ;;
esac

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Invalidate the previous build before replacing dependencies or generated files.
rm -f -- server/.planner-build
npm ci --include=dev --prefix server
npm ci --include=dev --prefix client
npm run swagger:generate --prefix server
INDEX_FORMAT=ejs npm run build --prefix client

link_generated() {
  local source=$1 destination=$2
  if [[ -L "$destination" ]]; then
    rm -- "$destination"
  elif [[ -e "$destination" ]]; then
    echo "Cannot link generated files over $destination. Move the existing file or directory aside and rebuild." >&2
    exit 1
  fi
  ln -s -- "$source" "$destination"
}

# Keep the server's own public files intact and serve the frontend in place.
for asset in assets favicon.ico logo192.png logo512.png manifest.json robots.txt; do
  link_generated "../../client/dist/$asset" "server/public/$asset"
done
link_generated ../../client/dist/index.ejs server/views/index.ejs

node -p 'process.platform + "-" + process.arch + " " + process.versions.modules' > server/.planner-build
echo "Planner built for $platform. Configure server/.env, then run ./run.sh."
