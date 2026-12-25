// Folio, served to this computer and to a phone on the same Wi-Fi. Nothing leaves your network: this is a plain file
// server for the folder it sits in. Stop it with Ctrl+C.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || process.env.PORT || 8123);
// (with a certificate beside it — make-cert.sh — the same folder is served over https, and the phone keeps a real
//  offline copy of the app; without one, over plain http, browsers refuse to keep anything)
const certFile = path.join(root, 'folio-cert.pem');
const keyFile = path.join(root, 'folio-key.pem');
const secure = fs.existsSync(certFile) && fs.existsSync(keyFile);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.pfb': 'application/octet-stream',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
};

const serve = (req, res) => {
    let rel = decodeURIComponent((req.url || '/').split('?')[0]);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(root, path.normalize(rel));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not here: ' + rel);
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
  fs.createReadStream(file).pipe(res);
};
const server = secure
  ? https.createServer({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }, serve)
  : http.createServer(serve);
server
  .listen(port, '0.0.0.0', () => {
    const nets = os.networkInterfaces();
    const lan = [];
    for (const list of Object.values(nets)) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) lan.push(n.address);
    console.log('');
    console.log('  Folio is running. Leave this window open while you read.');
    console.log('');
    const scheme = secure ? 'https' : 'http';
    console.log('  On this computer:  ' + scheme + '://localhost:' + port);
    for (const ip of lan) console.log('  On the iPhone:     ' + scheme + '://' + ip + ':' + port + '   (same Wi-Fi)');
    if (secure) console.log('  (https: the iPhone can keep its own offline copy once it has trusted the certificate)');
    if (!lan.length) console.log('  (No Wi-Fi address found: is this computer on a network?)');
    console.log('');
    console.log('  Ctrl+C stops it.');
    console.log('');
  })
  .on('error', (err) => {
    if (err.code === 'EADDRINUSE') console.error('\n  Port ' + port + ' is already in use. Try:  node server.mjs 8124\n');
    else console.error(err);
    process.exit(1);
  });
