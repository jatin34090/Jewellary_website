#!/usr/bin/env bash
# Runs on the VPS, in the folder that holds docker-compose.prod.yml and .env.production (~/vrinoor).
# The GitHub deploy workflow pipes this file to bash over SSH and passes the short commit id:
#   ssh ... "bash -s -- <short-sha>" < infrastructure/scripts/deploy-remote.sh
#
# Steps: pin the image version, back up the database, pull the images, start the stack, wait for health.
# Nothing secret is printed. Rolling back is another run of the deploy with an older commit id.
set -euo pipefail

SHORT_SHA="${1:?usage: deploy-remote.sh <short-commit-sha>}"
APP_DIR="${APP_DIR:-$HOME/vrinoor}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/vrinoor-backups}"
ENV_FILE=.env.production
COMPOSE=(docker compose --env-file "$ENV_FILE" -f docker-compose.prod.yml)

cd "$APP_DIR"
[ -f "$ENV_FILE" ] || { echo "Missing $APP_DIR/$ENV_FILE" >&2; exit 1; }

# Pin the images to this commit. The tag is sha-<first 12 characters>, as the Images workflow publishes it.
VERSION="sha-${SHORT_SHA:0:12}"
if grep -q '^VRINOOR_VERSION=' "$ENV_FILE"; then
  sed -i "s/^VRINOOR_VERSION=.*/VRINOOR_VERSION=$VERSION/" "$ENV_FILE"
else
  echo "VRINOOR_VERSION=$VERSION" >> "$ENV_FILE"
fi
echo "Deploying $VERSION"

# Back up the database before anything changes. The dump is written only if pg_dump succeeds.
POSTGRES_USER=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d= -f2-)
POSTGRES_DB=$(grep '^POSTGRES_DB=' "$ENV_FILE" | cut -d= -f2-)
mkdir -p "$BACKUP_DIR"
DUMP="$BACKUP_DIR/pre-deploy-$(date +%F-%H%M%S)-$VERSION.dump"
if "${COMPOSE[@]}" ps --status running postgres | grep -q postgres; then
  "${COMPOSE[@]}" exec -T postgres pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" > "$DUMP.partial"
  mv "$DUMP.partial" "$DUMP"
  echo "Backup written: $DUMP"
else
  echo "Postgres is not running yet, so there is nothing to back up (first deploy)."
fi

"${COMPOSE[@]}" pull
"${COMPOSE[@]}" up -d --remove-orphans

# The API is healthy only after the migrate job has succeeded. Wait up to 90 seconds.
for _ in $(seq 1 45); do
  if curl -fsS http://127.0.0.1:13001/api/v1/health/live >/dev/null 2>&1; then
    echo "Deployed $VERSION. API is healthy."
    exit 0
  fi
  sleep 2
done

echo "The API did not become healthy. Current state:" >&2
"${COMPOSE[@]}" ps >&2
"${COMPOSE[@]}" logs --tail=40 migrate api >&2 || true
exit 1
