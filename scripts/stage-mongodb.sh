#!/usr/bin/env bash
set -euo pipefail

version=8.0.38
# public_githash from MongoDB's release metadata (downloads.mongodb.org/full.json).
source_commit=11d6674e73e4b36060314e68d7a12656d6a12aab
platform=${1:?Specify the target Node.js platform, e.g. linux-x64.}

# Pinned MongoDB Community archives and SHA-256 digests published by MongoDB.
# Linux targets use the Ubuntu 24.04 builds (glibc and OpenSSL 3).
case "$platform" in
  linux-x64)
    artifact="linux/mongodb-linux-x86_64-ubuntu2404-$version.tgz"
    sha256=2885d4382bd47b96bfaf3edc7dec0ef44463e3e2a79479f584d20deb6182cda9
    ;;
  linux-arm64)
    artifact="linux/mongodb-linux-aarch64-ubuntu2404-$version.tgz"
    sha256=178f6a9ef70637626f44f9edda779848bb8c72000cd5f8f46c9eb5b2aa1d26d7
    ;;
  darwin-x64)
    artifact="osx/mongodb-macos-x86_64-$version.tgz"
    sha256=2ae70efb0aaa182477a96f5dc9062ec03d048cf98528d87c20328219020c14c1
    ;;
  darwin-arm64)
    artifact="osx/mongodb-macos-arm64-$version.tgz"
    sha256=5c372533187a7789b6b2f4d7856f0651557dfbed572dbe5f4c23f43578fc74df
    ;;
  *) printf 'No MongoDB Community bundle is configured for %s.\n' "$platform" >&2; exit 1 ;;
esac

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
cache=${PLANNER_MONGODB_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/planner/mongodb}
basename=${artifact##*/}
archive="$cache/$basename"
url="https://fastdl.mongodb.org/$artifact"
destination="dist/$platform"
mkdir -p -- "$cache" "$destination"

partial=
staging=
cleanup() {
  if [[ -n "$partial" ]]; then rm -f -- "$partial"; fi
  if [[ -n "$staging" ]]; then rm -rf -- "$staging"; fi
}
trap cleanup EXIT

verify_archive() {
  local sum
  if command -v sha256sum >/dev/null 2>&1; then
    sum=$(sha256sum < "$1") || return 1
  else
    sum=$(shasum -a 256 < "$1") || return 1
  fi
  [[ "${sum%% *}" == "$sha256" ]]
}

if [[ -f "$archive" ]] && verify_archive "$archive"; then
  printf 'Using cached MongoDB %s for %s.\n' "$version" "$platform"
else
  if [[ -f "$archive" ]]; then
    printf 'Cached MongoDB archive failed checksum verification; downloading a fresh copy.\n' >&2
  fi
  printf 'Downloading MongoDB %s for %s.\n' "$version" "$platform"
  partial=$(mktemp "$cache/.${basename}.XXXXXXXX")
  curl --fail --silent --show-error --location --retry 2 --connect-timeout 15 \
    --proto '=https' --proto-redir '=https' --output "$partial" "$url"
  if ! verify_archive "$partial"; then
    printf 'MongoDB checksum mismatch: %s\n' "$url" >&2
    exit 1
  fi
  mv -f -- "$partial" "$archive"
  partial=
fi

staging=$(mktemp -d "$destination/.mongodb.XXXXXXXX")
tar -xzf "$archive" --strip-components=1 -C "$staging"
if [[ ! -x "$staging/bin/mongod" || ! -x "$staging/bin/mongos" || ! -f "$staging/LICENSE-Community.txt" ]]; then
  printf 'The MongoDB archive is missing its executables or license.\n' >&2
  exit 1
fi
rm -f -- "$staging/bin/install_compass"

# Keep the original license and notices beside the verbatim executables.
# Give recipients the matching upstream source without an additional charge.
cat > "$staging/PLANNER-MONGODB.txt" <<EOF
MongoDB Community Server $version for $platform

Binary archive: $url
SHA-256: $sha256
Corresponding source: https://github.com/mongodb/mongo/archive/$source_commit.tar.gz
License: LICENSE-Community.txt (Server Side Public License, version 1)

MongoDB is a separate program and its executables are unmodified. See the
included upstream notices for third-party components.
EOF

chmod 755 "$staging"
rm -rf -- "$destination/mongodb"
mv -- "$staging" "$destination/mongodb"
staging=
printf 'Staged MongoDB in %s/mongodb.\n' "$destination"
