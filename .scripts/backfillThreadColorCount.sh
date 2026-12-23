#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

usage() {
  echo "Usage: bash .scripts/backfillThreadColorCount.sh --target local|live [--uri URI] [--database NAME] [--dry-run|--apply] [--confirm-live]"
}

uri="${MONGODB_URI:-}"
database="${MONGODB_DATABASE:-}"
target=''
apply=false
confirm_live=false
mode_specified=false

while (($# > 0)); do
  case "$1" in
    --uri|--database|--target)
      if (($# < 2)) || [[ "$2" == --* ]]; then
        echo "$1 requires a value" >&2
        usage >&2
        exit 2
      fi
      case "$1" in
        --uri) uri="$2" ;;
        --database) database="$2" ;;
        --target) target="$2" ;;
      esac
      shift 2
      ;;
    --apply|--dry-run)
      if "$mode_specified"; then
        echo "Choose only one of --apply and --dry-run" >&2
        exit 2
      fi
      mode_specified=true
      [[ "$1" == --apply ]] && apply=true
      shift
      ;;
    --confirm-live)
      confirm_live=true
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -z "$uri" || -z "$database" ]]; then
  echo "Provide --uri and --database, or set MONGODB_URI and MONGODB_DATABASE" >&2
  usage >&2
  exit 2
fi
if [[ ! "$uri" =~ ^mongodb(\+srv)?:// ]]; then
  echo "MongoDB URI must start with mongodb:// or mongodb+srv://" >&2
  exit 2
fi
if [[ ! "$database" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "Database name may contain only letters, numbers, dots, underscores, and hyphens" >&2
  exit 2
fi
if [[ "$target" != local && "$target" != live ]]; then
  echo "Choose --target local or --target live" >&2
  exit 2
fi
if "$apply" && [[ "$target" == live ]] && ! "$confirm_live"; then
  echo "Live writes require --confirm-live" >&2
  exit 2
fi
if "$confirm_live" && [[ "$target" != live ]]; then
  echo "--confirm-live can only be used with --target live" >&2
  exit 2
fi
if ! command -v mongosh >/dev/null 2>&1; then
  echo "mongosh is required to run this backfill" >&2
  exit 127
fi

apply_json=false
confirm_live_json=false
if "$apply"; then
  apply_json=true
fi
if "$confirm_live"; then
  confirm_live_json=true
fi

cd "$REPO_ROOT"
MIGRATION_OPTIONS="var migrationOptions = { database: '${database}', target: '${target}', apply: ${apply_json}, confirmLive: ${confirm_live_json} };"

mongosh "$uri" --quiet --eval "$MIGRATION_OPTIONS" \
  "$SCRIPT_DIR/backfillThreadColorCount.mongo.js"
