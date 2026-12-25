#!/bin/bash
# Makes the certificate that lets the iPhone keep its own offline copy of Folio.
# Run it once, in this folder:   bash make-cert.sh
# Then start Folio as usual, and on the iPhone open the https:// address it prints,
# accept the warning once, and (see "Read me first.txt") trust the certificate.
cd "$(dirname "$0")" || exit 1
if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl was not found. On a Mac it comes with the system; on Windows use Git Bash."
  exit 1
fi
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
if [ -z "$IP" ]; then
  IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
fi
if [ -z "$IP" ]; then
  echo "Could not find this computer's Wi-Fi address. Run this while connected to the Wi-Fi."
  exit 1
fi
echo "Making a certificate for this computer ($IP) ..."
openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
  -keyout folio-key.pem -out folio-cert.pem \
  -subj "/CN=Folio on this computer" \
  -addext "subjectAltName=IP:$IP,IP:127.0.0.1,DNS:localhost" \
  -addext "extendedKeyUsage=serverAuth" >/dev/null 2>&1
if [ ! -f folio-cert.pem ]; then
  echo "It did not work. Tell me what openssl printed:  openssl version"
  exit 1
fi
echo ""
echo "Done: folio-cert.pem and folio-key.pem are in this folder."
echo ""
echo "On the iPhone, once:"
echo "  1. Send folio-cert.pem to the phone (AirDrop, or email it to yourself) and tap it to install the profile."
echo "  2. Settings > General > About > Certificate Trust Settings > turn on 'Folio on this computer'."
echo "  3. Start Folio, open the https:// address it prints, and add it to the Home Screen."
echo "After that the app is kept on the phone and opens with the laptop off."
