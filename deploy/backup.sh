#!/usr/bin/env bash
# Consistent copy of the SQLite database (online backup API, safe while the app runs),
# gzipped to $BACKUP_DIR/momo-YYYY-MM-DD.db.gz. Keeps the newest $BACKUP_KEEP momo-*.db.gz
# files and never touches other files. Prints the path of the new backup on the last line.
# Runs as the momo user (momo-backup.timer, or over ssh from pull-backup.ps1).
set -euo pipefail

data_dir="${KANA_DATA_DIR:-/home/momo/data}"
backup_dir="${BACKUP_DIR:-/home/momo/backups}"
keep="${BACKUP_KEEP:-14}"
db="$data_dir/kana.sqlite3"

[ -f "$db" ] || { echo "No database at $db" >&2; exit 1; }

umask 077
mkdir -p "$backup_dir"
tmp="$(mktemp "$backup_dir/.momo-XXXXXX.db")"
trap 'rm -f "$tmp" "$tmp.gz"' EXIT

python3 - "$db" "$tmp" <<'PY'
import sqlite3
import sys

src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
result = dst.execute("PRAGMA integrity_check").fetchone()[0]
if result != "ok":
    sys.exit(f"integrity_check failed: {result}")
dst.close()
src.close()
PY

out="$backup_dir/momo-$(date +%F).db.gz"
gzip -c "$tmp" > "$tmp.gz"
mv "$tmp.gz" "$out"

# retention: only files matching our own naming scheme are ever deleted
ls -1 "$backup_dir"/momo-????-??-??.db.gz | sort | head -n "-$keep" | xargs -r rm --

echo "$out"
