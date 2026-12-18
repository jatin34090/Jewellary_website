#!/usr/bin/env bash
# Dumps the VRINOOR database from the running production container, verifies the dump is not empty,
# and keeps only the newest dumps. Run from the repository root on the VPS:
#   BACKUP_DIR=/var/backups/vrinoor KEEP=14 bash infrastructure/scripts/backup-postgres.sh
# The database password stays inside the container. Nothing secret is printed or written to the dump name.
set -euo pipefail

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE=(docker compose -p vrinoor -f docker-compose.prod.yml --env-file "$ENV_FILE")
BACKUP_DIR="${BACKUP_DIR:-/var/backups/vrinoor}"
KEEP="${KEEP:-14}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$BACKUP_DIR/vrinoor-$stamp.dump"

# Custom format lets pg_restore pick individual objects and restore selectively.
"${COMPOSE[@]}" exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' > "$target"

if [ ! -s "$target" ]; then
  rm -f "$target"
  echo "Backup failed: the dump is empty" >&2
  exit 1
fi

# Keep the newest $KEEP dumps. Older ones are removed only after the new dump is verified above.
ls -1t "$BACKUP_DIR"/vrinoor-*.dump | tail -n +"$((KEEP + 1))" | xargs -r rm -f

echo "Backup written: $target ($(du -h "$target" | cut -f1))"
