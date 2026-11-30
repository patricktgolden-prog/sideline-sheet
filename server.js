// Sideline Sheet: local test server. Works the same way as the Vercel site.
// Run:  node server.js   then open http://localhost:8787
const http = require('http');
const fs = require('fs');
const path = require('path');

// Load .env (NEAR_API_KEY, ACCESS_CODE, NEAR_MODEL) without any installs.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch (e) { /* no .env file */ }
if (!process.env.NEAR_TIMEOUT_MS) process.env.NEAR_TIMEOUT_MS = '120000';

const { analyzeHandler, statusHandler } = require('./lib/analyze');
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PORT = Number(process.env.PORT || 8787);

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/analyze') return analyzeHandler(req, res);
  if (url.pathname === '/api/status') return statusHandler(req, res);
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUBLIC)) { res.statusCode = 403; return res.end('Forbidden'); }
  if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log('Sideline Sheet running at http://localhost:' + PORT);
  if (!process.env.NEAR_API_KEY || process.env.NEAR_API_KEY.startsWith('paste')) console.log('Warning: no NEAR_API_KEY in .env, so checks will fail.');
});
