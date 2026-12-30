#!/bin/sh
exec node --max-old-space-size=64 /app/backup.mjs "$@"
