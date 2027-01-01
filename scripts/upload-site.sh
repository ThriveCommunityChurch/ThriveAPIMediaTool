#!/usr/bin/env bash
# Uploads a finished build to the Amplify app and waits until it is live.
# Usage: upload-site.sh <app id> <branch> <build folder>
set -euo pipefail
app="$1" branch="$2" build="$3"
[ -f "$build/index.html" ] || { echo "No index.html in $build." >&2; exit 66; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(cd "$build" && python3 -m zipfile -c "$work/site.zip" ./*)

read -r job url < <(aws amplify create-deployment --app-id "$app" --branch-name "$branch" \
  --query '[jobId,zipUploadUrl]' --output text)
[[ -n "${job:-}" && "${url:-}" == https://* ]] || { echo "Amplify gave no upload address." >&2; exit 70; }
echo "::add-mask::$url"
curl --fail --silent --show-error --connect-timeout 30 --max-time 300 --retry 3 \
  --upload-file "$work/site.zip" "$url"
aws amplify start-deployment --app-id "$app" --branch-name "$branch" --job-id "$job" >/dev/null

for _ in $(seq 60); do
  status=$(aws amplify get-job --app-id "$app" --branch-name "$branch" --job-id "$job" \
    --query job.summary.status --output text)
  case "$status" in
    SUCCEED) echo "Deployment $job is live."; exit 0 ;;
    FAILED | CANCELLED) echo "Deployment $job: $status" >&2; exit 1 ;;
  esac
  sleep "${POLL_SECONDS:-5}"
done
echo "Deployment $job did not finish in time." >&2
exit 124
