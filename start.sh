#!/bin/bash
# From a terminal: ./start.sh  (or: bash start.sh)
cd "$(dirname "$0")" || exit 1
PORT="${1:-8123}"
if command -v node >/dev/null 2>&1; then exec node server.mjs "$PORT"; fi
if command -v python3 >/dev/null 2>&1; then exec python3 server.py "$PORT"; fi
echo "Folio needs Node.js or Python 3 to hand the files to your browser."
