#!/usr/bin/env bash
# Fail if the fork's diff against upstream touches a file outside the reviewed allowlist.
# Usage: tools/fork/check-custom-diff.sh [upstream-ref]
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
base="${1:-upstream/main}"
allowed="$(mktemp)"
trap 'rm -f "$allowed"' EXIT
sort -u tools/fork/custom-files.txt > "$allowed"
unexpected="$(git diff --name-only "$base"...HEAD | sort -u | grep -vxF -f "$allowed" || true)"
if [ -n "$unexpected" ]; then
  echo "Unexpected fork changes (add them to tools/fork/custom-files.txt after review):" >&2
  printf '%s\n' "$unexpected" >&2
  exit 1
fi
echo "Fork diff is limited to the reviewed custom files."
