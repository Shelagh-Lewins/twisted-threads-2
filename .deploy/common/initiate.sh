#!/bin/bash
# Run on the machine with the Meteor checkout.
set -euo pipefail

if [[ $# != 1 ]]; then
  echo "Usage: $0 path/to/.env" >&2
  exit 1
fi

script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
# SERVER is the SSH destination. SITE_URL selects the Nginx site to check.
. "$1"
: "${SERVER:?Set SERVER in the deployment environment file}"
: "${SITE_URL:?Set SITE_URL in the deployment environment file}"

if [[ ! "$SITE_URL" =~ ^https://[A-Za-z0-9.-]+$ ]]; then
  echo "SITE_URL must be an HTTPS site URL with no path." >&2
  exit 1
fi

ssh_options=()
if [[ -n "${KEYFILE:-}" ]]; then
  ssh_options+=(-i "$KEYFILE")
fi

# Use a fresh directory so an earlier build cannot be uploaded by mistake.
build_dir=$(mktemp -d)
remote_stage=
cleanup() {
  rm -rf -- "$build_dir"
  if [[ -n "$remote_stage" ]]; then
    ssh "${ssh_options[@]}" "$SERVER" "rm -rf -- '$remote_stage'" || true
  fi
}
trap cleanup EXIT

meteor build --server-only "$build_dir"
shopt -s nullglob
archives=("$build_dir"/*.tar.gz)
if (( ${#archives[@]} != 1 )); then
  echo "Expected exactly one Meteor build archive." >&2
  exit 1
fi

# Give each upload its own directory on the server.
remote_stage=$(ssh "${ssh_options[@]}" "$SERVER" \
  'mkdir -p /var/www/twistedthreads/tmp && mktemp -d /var/www/twistedthreads/tmp/deploy.XXXXXXXX')
if [[ ! "$remote_stage" =~ ^/var/www/twistedthreads/tmp/deploy\.[A-Za-z0-9]+$ ]]; then
  remote_stage=
  echo "Unexpected remote staging path." >&2
  exit 1
fi

scp "${ssh_options[@]}" "${archives[0]}" "$SERVER:$remote_stage/bundle.tar.gz"
scp "${ssh_options[@]}" "$script_dir/work.sh" "$SERVER:$remote_stage/work.sh"
# Hand off cleanup to work.sh so a dropped SSH connection cannot remove files it is using.
uploaded_stage=$remote_stage
remote_stage=
ssh "${ssh_options[@]}" "$SERVER" "bash '$uploaded_stage/work.sh' '$uploaded_stage' '$SITE_URL'"
