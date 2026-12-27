#!/bin/sh
set -e
node scripts/migrate.mjs
exec npx next start --hostname 0.0.0.0 --port "${PORT:-3000}"
