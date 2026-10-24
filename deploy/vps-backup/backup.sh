#!/bin/sh
# MiBarrio off-site backup, installed on the owner's VPS at /opt/mibarrio-backup/backup.sh.
# Downloads a consistent copy of the production database every night and keeps
# 14 daily, 8 weekly (Sundays) and 6 monthly (1st of month) gzip copies.
# Config (/opt/mibarrio-backup/config, chmod 600) defines BACKUP_URL and BACKUP_TOKEN.
# Cron (root): 30 6 * * * /opt/mibarrio-backup/backup.sh   (06:30 UTC = 03:30 Argentina)
set -eu
umask 077
DIR=/opt/mibarrio-backup
DEST="$DIR/copias"
LOG="$DIR/backup.log"
. "$DIR/config"
mkdir -p "$DEST/diarias" "$DEST/semanales" "$DEST/mensuales"
STAMP=$(date -u +%Y-%m-%dT%H%MZ)
TMP=$(mktemp "$DEST/.descarga.XXXXXX")
trap 'rm -f "$TMP"' EXIT
fail() { echo "$(date -u +%FT%TZ) ERROR $1" >> "$LOG"; exit 1; }

curl -4 -fsS --retry 3 --retry-delay 30 --max-time 300 -H "Authorization: Bearer $BACKUP_TOKEN" -o "$TMP" "$BACKUP_URL" || fail "no se pudo descargar la copia"
[ "$(head -c 15 "$TMP")" = "SQLite format 3" ] || fail "la descarga no es una base SQLite"
SIZE=$(wc -c < "$TMP")

FILE="$DEST/diarias/mibarrio-$STAMP.sqlite.gz"
gzip -c "$TMP" > "$FILE"
[ "$(date -u +%u)" = 7 ] && cp "$FILE" "$DEST/semanales/"
[ "$(date -u +%d)" = 01 ] && cp "$FILE" "$DEST/mensuales/"

# Retention: newest first, delete beyond the limit.
ls -1t "$DEST"/diarias/*.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t "$DEST"/semanales/*.gz 2>/dev/null | tail -n +9 | xargs -r rm -f
ls -1t "$DEST"/mensuales/*.gz 2>/dev/null | tail -n +7 | xargs -r rm -f

echo "$(date -u +%FT%TZ) ok $SIZE bytes -> $(basename "$FILE")" >> "$LOG"
