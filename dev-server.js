// Local static server for testing on your Wi-Fi before deploying: node dev-server.js [port]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const PORT = Number(process.argv[2]) || 8080;
const ROOT = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  if (p === '/tv') p = '/tv.html';
  if (p === '/how') p = '/how.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, () => {
  const lan = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && /^(192\.168|10\.)/.test(a.address)).map((a) => a.address);
  console.log(`TV:     http://${lan[0] || 'localhost'}:${PORT}/tv`);
  console.log(`Phones: scan the QR code on the TV (same Wi-Fi)`);
});
