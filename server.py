#!/usr/bin/env python3
"""Folio, served to this computer and to a phone on the same Wi-Fi. Nothing leaves your network."""
import http.server
import os
import socket
import socketserver
import ssl
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
CERT = os.path.join(ROOT, "folio-cert.pem")
KEY = os.path.join(ROOT, "folio-key.pem")
SECURE = os.path.exists(CERT) and os.path.exists(KEY)


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".woff2": "font/woff2",
        ".bin": "application/octet-stream",
        ".webp": "image/webp",
        ".pfb": "application/octet-stream",
    }

    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


def lan_addresses():
    out = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in out:
                out.append(ip)
    except OSError:
        pass
    return out


socketserver.TCPServer.allow_reuse_address = True
try:
    with socketserver.ThreadingTCPServer(("0.0.0.0", PORT), Handler) as httpd:
        if SECURE:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(CERT, KEY)
            httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
        print("")
        print("  Folio is running. Leave this window open while you read.")
        print("")
        scheme = "https" if SECURE else "http"
        print("  On this computer:  %s://localhost:%d" % (scheme, PORT))
        for ip in lan_addresses():
            print("  On the iPhone:     %s://%s:%d   (same Wi-Fi)" % (scheme, ip, PORT))
        if SECURE:
            print("  (https: the iPhone can keep its own offline copy once it has trusted the certificate)")
        print("")
        print("  Ctrl+C stops it.")
        print("")
        httpd.serve_forever()
except OSError as err:
    print("\n  Could not start on port %d: %s" % (PORT, err))
    print("  Try another port:  python3 server.py 8124\n")
    sys.exit(1)
except KeyboardInterrupt:
    print("\n  Stopped.\n")
