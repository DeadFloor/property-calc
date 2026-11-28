#!/usr/bin/env bash
# Abort if any private figure appears in the tracked/staged files of this PUBLIC repo.
# The pattern list lives OUTSIDE the repo (it is itself private):
#   PRIVACY_PATTERNS=/path/to/privacy-patterns.txt ./privacy-check.sh
set -euo pipefail
cd "$(dirname "$0")"
PAT="${PRIVACY_PATTERNS:-/workspace/steve/property-calculator/privacy-patterns.txt}"
if [ ! -f "$PAT" ]; then echo "privacy-check: pattern file not found ($PAT) — refusing to continue." >&2; exit 2; fi
files=$( { git ls-files; git diff --cached --name-only; git ls-files --others --exclude-standard; } | sort -u )
hits=0
while IFS= read -r f; do
  [ -f "$f" ] || continue
  if grep -I -n -F -f "$PAT" -- "$f" >/dev/null 2>&1; then
    echo "privacy-check: private figure found in $f:" >&2
    grep -I -n -o -F -f "$PAT" -- "$f" | head -5 | sed 's/^/    line /' >&2
    hits=1
  fi
done <<< "$files"
# also scan commit messages
if git rev-parse HEAD >/dev/null 2>&1 && git log --format=%B | grep -F -f "$PAT" >/dev/null; then echo "privacy-check: private figure in a commit message" >&2; hits=1; fi
if [ "$hits" -ne 0 ]; then echo "privacy-check: FAILED — do not push." >&2; exit 1; fi
echo "privacy-check: OK ($(echo "$files" | grep -c .) files scanned, $(grep -c . "$PAT") patterns)"
