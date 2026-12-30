#!/usr/bin/env bash
# Waits for CI on the current commit, and fails unless it passes.
set -euo pipefail

commit=$(git rev-parse HEAD)
# After a push it can take a moment to start.
for _ in {1..12}; do
  run=$(gh run list --workflow ci.yml --commit "$commit" --limit 1 --json databaseId --jq '.[].databaseId')
  if [ -n "$run" ]; then
    gh run watch "$run" --exit-status --interval 30
    exit
  fi
  sleep 5
done
echo "CI never started on $commit. Is it pushed?" >&2
exit 1
