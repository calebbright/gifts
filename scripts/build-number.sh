#!/bin/bash
# Prints the build number for a commit: YYMMDD.N
#   YYMMDD  the commit date in Brisbane, where the team is
#   N       the pull request the commit merged, read from the commit subject:
#           "Merge pull request #12: ..." (merge method) or "... (#12)" (squash).
#           0 for a commit that did not come from a pull request, such as a local build of a branch.
# The same commit always gets the same number on any machine, so the number in the app matches the one in the chat.
# The time zone is fixed on purpose: a TZ set in the caller's shell must not name a different day.
# Usage: scripts/build-number.sh [commit]   (default HEAD)
set -euo pipefail
export TZ=Australia/Brisbane
SHA=$(git rev-parse "${1:-HEAD}")
# format-local converts the commit's own time zone to the one set above
DAY=$(git show -s --format=%cd --date=format-local:%y%m%d "$SHA")
SUBJECT=$(git show -s --format=%s "$SHA")
PR=0
if [[ $SUBJECT =~ ^Merge\ pull\ request\ \#([0-9]+) ]]; then
  PR=${BASH_REMATCH[1]}
elif [[ $SUBJECT =~ \(\#([0-9]+)\)$ ]]; then
  PR=${BASH_REMATCH[1]}
fi
printf '%s.%s\n' "$DAY" "$PR"
