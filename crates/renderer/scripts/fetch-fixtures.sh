#!/bin/sh
# Write the recorded renderer test fixtures into the working tree.
#
# The fixtures (the Coasys snapshot, the bundle it was recorded against, the
# images, the localeCompare vectors and the render gate's tree baselines) are
# about 120k lines of generated data. They are not on dev. They live on the
# tag `renderer-fixtures-v1`, a commit that holds only them. This script reads
# that tag, writes every file listed in `fixtures/MANIFEST.sha256`, and fails
# if a file's sha256 is different from the manifest.
#
# Usage: scripts/fetch-fixtures.sh [--check]
#   --check  only verify the files that are already there
# Environment:
#   WE_FIXTURES_REMOTE  remote to fetch the tag from (default: origin)
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
tag=renderer-fixtures-v1
manifest="$here/fixtures/MANIFEST.sha256"
remote=${WE_FIXTURES_REMOTE:-origin}

check() {
  # shasum ships with macOS and perl-equipped Linux; sha256sum is GNU coreutils only.
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$here" && sha256sum --quiet -c "$manifest")
  else
    (cd "$here" && shasum -a 256 -c "$manifest" >/dev/null)
  fi
}

if [ "${1:-}" = "--check" ]; then
  check
  exit
fi

cd "$here"
if ! git rev-parse -q --verify "refs/tags/$tag^{commit}" >/dev/null; then
  git fetch -q --no-tags "$remote" "refs/tags/$tag:refs/tags/$tag"
fi
while read -r _sum path; do
  mkdir -p "$(dirname "$path")"
  git cat-file -p "$tag:crates/renderer/$path" > "$path.tmp"
  mv "$path.tmp" "$path"
done < "$manifest"
check
echo "fixtures: $(wc -l < "$manifest") files from $tag, sha256 verified"
