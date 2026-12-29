#!/bin/bash
set -euo pipefail

if [[ $# != 2 ]]; then
  echo "Usage: $0 path/to/.env https://site-hostname" >&2
  exit 1
fi

script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
site_url=$2
. "$1"
: "${SERVER:?Set SERVER in the deployment environment file}"
site_url=${SITE_URL:-$site_url}

if [[ ! "$site_url" =~ ^https://[A-Za-z0-9.-]+$ ]]; then
  echo "Expected an HTTPS site URL with no path." >&2
  exit 1
fi

ssh_options=()
if [[ -n "${KEYFILE:-}" ]]; then
  ssh_options+=(-i "$KEYFILE")
fi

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

remote_stage=$(ssh "${ssh_options[@]}" "$SERVER" \
  'mkdir -p /var/www/twistedthreads/tmp && mktemp -d /var/www/twistedthreads/tmp/deploy.XXXXXXXX')
if [[ ! "$remote_stage" =~ ^/var/www/twistedthreads/tmp/deploy\.[A-Za-z0-9]+$ ]]; then
  remote_stage=
  echo "Unexpected remote staging path." >&2
  exit 1
fi

scp "${ssh_options[@]}" "${archives[0]}" "$SERVER:$remote_stage/bundle.tar.gz"
scp "${ssh_options[@]}" "$script_dir/work.sh" "$SERVER:$remote_stage/work.sh"
uploaded_stage=$remote_stage
remote_stage=
ssh "${ssh_options[@]}" "$SERVER" "bash '$uploaded_stage/work.sh' '$uploaded_stage' '$site_url'"
