#!/bin/bash
# Double-click this on a Mac. It starts Folio and opens it in your browser.
cd "$(dirname "$0")" || exit 1
PORT=8123
# (with a certificate in this folder the server speaks https, so open that address)
SCHEME=http
[ -f folio-cert.pem ] && [ -f folio-key.pem ] && SCHEME=https
if command -v node >/dev/null 2>&1; then
  ( sleep 1; open "$SCHEME://localhost:$PORT" >/dev/null 2>&1 ) &
  node server.mjs "$PORT"
elif command -v python3 >/dev/null 2>&1; then
  ( sleep 1; open "$SCHEME://localhost:$PORT" >/dev/null 2>&1 ) &
  python3 server.py "$PORT"
else
  echo ""
  echo "  Folio needs either Node.js or Python 3 to hand the files to your browser."
  echo "  Python 3 comes with the Xcode command line tools: run  xcode-select --install"
  echo "  Node.js is at https://nodejs.org"
  echo ""
  read -n 1 -s -r -p "  Press any key to close."
fi
