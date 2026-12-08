#!/usr/bin/env bash
# Copy the saves to a dated, compressed file and keep the newest 14.
# Runs daily from wicked-backup.timer (as the wicked user). Safe while the
# game is running: SQLite's VACUUM INTO makes a consistent copy.
set -euo pipefail

DATA_DIR="${DATA_DIR:-/var/lib/somethingwicked/data}"
BACKUP_DIR="${BACKUP_DIR:-$(dirname "$DATA_DIR")/backups}"
KEEP="${KEEP:-14}"
stamp="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"

if [ -f "$DATA_DIR/valley.db" ]; then
  tmp="$BACKUP_DIR/valley-$stamp.db"
  DB="$DATA_DIR/valley.db" OUT="$tmp" node --no-warnings -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.env.DB);
    db.exec("VACUUM INTO \x27" + process.env.OUT.replace(/\x27/g, "") + "\x27");
    db.close();
  '
  gzip -f "$tmp"
  echo "backup written: $tmp.gz"
elif [ -d "$DATA_DIR" ] && [ -n "$(ls -A "$DATA_DIR" 2>/dev/null)" ]; then
  tar -czf "$BACKUP_DIR/data-$stamp.tar.gz" -C "$DATA_DIR" .
  echo "backup written: $BACKUP_DIR/data-$stamp.tar.gz"
else
  echo "nothing to back up yet in $DATA_DIR"
  exit 0
fi

# keep the newest $KEEP files
# shellcheck disable=SC2012
ls -1t "$BACKUP_DIR" | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f -- "${BACKUP_DIR:?}/$old"; done
