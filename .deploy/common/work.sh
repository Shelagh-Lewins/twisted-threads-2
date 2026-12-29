#!/bin/bash
# Run on the server as the app user.
set -euo pipefail

app_dir=/var/www/twistedthreads
stage=$1
site_url=$2
# Passenger uses this stable path. The symlink selects the release directory.
active="$app_dir/bundle"
releases="$app_dir/releases"

if [[ ! "$stage" =~ ^"$app_dir"/tmp/deploy\.[A-Za-z0-9]+$ ]]; then
  echo "Unexpected deployment staging path." >&2
  exit 1
fi
trap 'rm -rf -- "$stage"' EXIT

# Hold the lock through activation, verification, and any rollback.
exec 9>"$app_dir/tmp/deploy.lock"
if ! flock -n 9; then
  echo "Another deployment is in progress." >&2
  exit 1
fi

switch_bundle() {
  local pending="$stage/bundle-link"
  # Rename a ready symlink into place so the active path stays available.
  ln -s -- "$1" "$pending" && mv -Tf -- "$pending" "$active"
}

# Identify the Node executable by the running process's release directory.
# The deploy shell's Node can differ from the one Passenger uses.
running_node() {
  local cwd pid_dir binary
  for cwd in /proc/[0-9]*/cwd; do
    [[ "$(readlink -- "$cwd" 2>/dev/null)" == "$1/programs/server" ]] || continue
    pid_dir=${cwd%/cwd}
    binary=$(readlink -- "$pid_dir/exe" 2>/dev/null) || continue
    if [[ "${binary##*/}" == node && -x "$binary" && ( -z "${2:-}" || "$binary" == "$2" ) ]]; then
      printf '%s\n' "$binary"
      return 0
    fi
  done
  return 1
}

request() {
  local host=${site_url#https://}
  # Connect to local Nginx while keeping the hostname for TLS and site selection.
  curl --silent --noproxy '*' --max-time 5 --resolve "$host:443:127.0.0.1" \
    --output /dev/null --write-out '%{http_code} %{content_type}' "$site_url$1"
}

verify_release() {
  local release=$1 node=$2 css=${3:-} attempt html_status css_status
  # Allow time for Passenger to start a process from the selected release.
  for ((attempt = 1; attempt <= 12; attempt++)); do
    html_status=$(request /all-patterns) || true
    if [[ "$html_status" == "200 text/html"* ]] && running_node "$release" "$node" >/dev/null; then
      if [[ -z "$css" ]]; then
        return 0
      fi
      css_status=$(request "$css") || true
      if [[ "$css_status" == "200 text/css"* ]]; then
        return 0
      fi
    fi
    sleep 2
  done
  return 1
}

tar -xzf "$stage/bundle.tar.gz" -C "$stage"
candidate="$stage/bundle"
required_version=$(<"$candidate/.node_version.txt")
if [[ ! -d "$active" ]]; then
  echo "Set up and start the first release manually before using this script." >&2
  exit 1
fi
previous=$(readlink -f -- "$active")
active_version=$(<"$previous/.node_version.txt")
# Both releases must use the same Node version so rollback needs no config change.
if [[ "$required_version" != "$active_version" ]]; then
  echo "The candidate requires Node $required_version and the active bundle requires $active_version. Perform the Node upgrade and first deployment with the new runtime manually." >&2
  exit 1
fi
# Wake the active Passenger app if it has no running process yet.
request /all-patterns >/dev/null || true
if ! candidate_node=$(running_node "$previous"); then
  echo "Could not find the running Passenger Node process for $previous. Check the site and try again." >&2
  exit 1
fi
running_version=$("$candidate_node" --version)
if [[ "$running_version" != "$required_version" ]]; then
  echo "The bundle requires Node $required_version, but Passenger is running $running_version ($candidate_node). Correct the Passenger Node setting manually before deploying." >&2
  exit 1
fi

# Read the exact stylesheet URL from the packaged Meteor manifest.
css_url=$("$candidate_node" -e '
  const { manifest } = require(process.argv[1]);
  const css = manifest.find(({ url }) => /^\/build-chunks\/main\.[0-9a-f]{16}\.css$/.test(url));
  if (!css) throw new Error("Expected a main stylesheet in the client manifest");
  process.stdout.write(css.url);
' "$candidate/programs/web.browser/program.json")

(
  cd "$candidate/programs/server"
  # Install and rebuild server dependencies under Passenger's Node version.
  export PATH="${candidate_node%/*}:$PATH"
  if [[ -f package-lock.json ]]; then
    npm ci --omit=dev
  else
    npm install --omit=dev
  fi
)

if [[ -f "$active/Passengerfile.json" ]]; then
  cp -- "$active/Passengerfile.json" "$candidate/"
fi

mkdir -p -- "$releases"
mkdir -p -- "$candidate/tmp" "$previous/tmp"
if [[ ! -w "$previous/tmp" || ( -e "$previous/tmp/restart.txt" && ! -w "$previous/tmp/restart.txt" ) ]]; then
  echo "Cannot request a Passenger restart for the rollback release at $previous." >&2
  exit 1
fi
release_id="$(date '+%Y%m%d%H%M%S')-${stage##*.}"
release="$releases/$release_id"
mv -- "$candidate" "$release"
# On the first deploy with release directories, preserve the original bundle
# as a rollback target and put a symlink at the path Passenger already uses.
if [[ -d "$active" && ! -L "$active" ]]; then
  previous="$releases/legacy-$release_id"
  mv -- "$active" "$previous"
  if ! switch_bundle "$previous"; then
    mv -- "$previous" "$active"
    exit 1
  fi
fi

switch_bundle "$release"
# Passenger checks tmp/restart.txt on requests to the app.
if touch -- "$active/tmp/restart.txt" && verify_release "$release" "$candidate_node" "$css_url"; then
  echo "Verified $release with its Node runtime and stylesheet. Previous releases retained."
  exit 0
fi

# Restore the previous release before asking Passenger to restart again.
echo "Release verification failed for $release." >&2
switch_bundle "$previous"
if touch -- "$active/tmp/restart.txt" && verify_release "$previous" "$candidate_node"; then
  echo "Restored and verified $previous." >&2
else
  echo "Restored the symlink to $previous, but could not verify the app. Check Passenger and Nginx logs." >&2
fi
exit 1
