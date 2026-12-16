#!/bin/sh
# Stream the database to the host without granting the app access to Docker.
set -eu
umask 077
cd "$(dirname "$0")/.."
if docker compose exec -T --user node web node -e "process.exit(process.env.CENTLET_DB_HOST?0:1)" 2>/dev/null; then
  echo "External PostgreSQL is enabled. Back up that database and the complete storage folder. See docs/self-hosting.md." >&2
  exit 1
fi
base="${CENTLET_BACKUP_DIR:-$HOME/.centlet/backups}"
mkdir -p "$base"
folder=$(mktemp -d "$base/centlet-$(date +%Y%m%d-%H%M%S)-XXXXXX")
docker compose exec -T db pg_dump -U postgres -d centlet -Fc > "$folder/database.partial"
docker compose exec -T db pg_restore --exit-on-error --file=/dev/null < "$folder/database.partial"
mv "$folder/database.partial" "$folder/database.dump"
printf 'Saved PostgreSQL backup to %s/database.dump\n' "$folder"
printf 'Also save your storage folder and original private keys separately. Attachments are outside the database.\n'
