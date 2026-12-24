#!/bin/bash
set -e

### Configuration ###

APP_DIR=/var/www/twistedthreads
RELEASES_DIR="$APP_DIR/releases"

### Automation steps ###

set -x

# Extract newly uploaded package
mkdir -p "$APP_DIR/tmp" "$RELEASES_DIR"
cd "$APP_DIR/tmp"
tar xzf "$APP_DIR/package.tar.gz"
rm -f "$APP_DIR/package.tar.gz"

# Install dependencies
cd "$APP_DIR/tmp/bundle/programs/server"
npm install --omit=dev
npm prune --omit=dev

# Copy over persistent files
if [[ -e "$APP_DIR/bundle/Passengerfile.json" ]]; then
  cp "$APP_DIR/bundle/Passengerfile.json" "$APP_DIR/tmp/bundle/"
fi

# Keep the active release in place while preparing the replacement.
RELEASE_DIR="$RELEASES_DIR/$(date '+%Y%m%d%H%M%S')-$$"
mv "$APP_DIR/tmp/bundle" "$RELEASE_DIR"

PREVIOUS_RELEASE=

# Migrate the existing bundle directory to a release once. Future switches
# replace only a symlink, so Passenger never observes a missing bundle path.
if [[ -e "$APP_DIR/bundle" && ! -L "$APP_DIR/bundle" ]]; then
  LEGACY_RELEASE_DIR="$RELEASES_DIR/legacy-$(date '+%Y%m%d%H%M%S')-$$"
  mv "$APP_DIR/bundle" "$LEGACY_RELEASE_DIR"
  PREVIOUS_RELEASE="$LEGACY_RELEASE_DIR"
  if ! ln -s "$PREVIOUS_RELEASE" "$APP_DIR/bundle"; then
    mv "$PREVIOUS_RELEASE" "$APP_DIR/bundle"
    exit 1
  fi
elif [[ -L "$APP_DIR/bundle" ]]; then
  PREVIOUS_RELEASE=$(readlink -f "$APP_DIR/bundle")
fi

NEXT_BUNDLE="$APP_DIR/bundle.next.$$"
ln -s "$RELEASE_DIR" "$NEXT_BUNDLE"
mv -Tf "$NEXT_BUNDLE" "$APP_DIR/bundle"

if ! passenger-config restart-app "$APP_DIR"; then
  if [[ -n "$PREVIOUS_RELEASE" ]]; then
    ROLLBACK_BUNDLE="$APP_DIR/bundle.rollback.$$"
    ln -s "$PREVIOUS_RELEASE" "$ROLLBACK_BUNDLE"
    mv -Tf "$ROLLBACK_BUNDLE" "$APP_DIR/bundle"
    passenger-config restart-app "$APP_DIR"
  fi
  exit 1
fi

# Keep the active release and its rollback target; remove older releases only
# after Passenger has accepted the new deployment.
find "$RELEASES_DIR" \
  -regextype posix-extended \
  -mindepth 1 \
  -maxdepth 1 \
  -type d \
  ! -path "$RELEASE_DIR" \
  ! -path "$PREVIOUS_RELEASE" \
  -regex "$RELEASES_DIR/(legacy-)?[0-9]{14}-[0-9]+" \
  -exec rm -rf -- {} +
