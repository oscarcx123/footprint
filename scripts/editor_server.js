const http = require('http');
const fs = require('fs');
const path = require('path');
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
};

const root = path.join(__dirname, '..');
const data = process.env.MAP_VISITS || path.join(root,'data','visits.json');
const dist = process.env.MAP_DIST || path.join(root,'dist');
const preview = process.argv.includes('--preview');
const port = process.env.PORT || (preview ? 8080 : 3000);

function isLocalAddress(addr) {
  return addr === '::1' || addr === '127.0.0.1' || addr === '::ffff:127.0.0.1';
}

const server = http.createServer((req, res) => {
  const { method, url } = req;
  // Save endpoint
  if (!preview && method === 'POST' && url === '/save-visits') {
    if (!isLocalAddress(req.socket.remoteAddress) ||
        !['127.0.0.1','localhost'].some(host => req.headers.origin === 'http://' + host + ':' + port) ||
        req.headers['content-type'] !== 'application/json') {
      res.writeHead(403, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ error: 'Forbidden' }));
      return;
    }
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const json = JSON.parse(body);
        if (!json || typeof json !== 'object') throw new Error('Invalid');
        const dest = data;
        const bak = dest + '.bak.' + Date.now();
        fs.copyFileSync(dest, bak);
        fs.writeFileSync(dest, JSON.stringify(json, null, 2), 'utf8');
        // Prune old backups, keep at most 3
        try {
          const dir = path.dirname(dest);
          const files = fs.readdirSync(dir).filter(f => f.startsWith('visits.json.bak.')).map(f => ({ f, p: path.join(dir, f), t: fs.statSync(path.join(dir,f)).mtimeMs }));
          files.sort((a,b)=>a.t - b.t);
          while (files.length > 3) {
            const rem = files.shift();
            try { fs.unlinkSync(rem.p); } catch (e) { /* ignore */ }
          }
        } catch (e) {
          /* ignore pruning errors */
        }
        res.writeHead(200, {'Content-Type':'application/json'});
        res.end(JSON.stringify({ ok: true, backup: bak }));
        console.log('Saved visits.json; backup at', bak);
      } catch (e) {
        res.writeHead(400, {'Content-Type':'application/json'});
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Serve static files under project root
  const f = url === '/' ? (preview ? '/index.html' : '/editor.html') : url;
  if (preview && (method === 'POST' || f === '/editor.html')) {
    res.writeHead(404); res.end(); return;
  }
  const filePath = !preview && f === '/data/visits.json' ? data :
    f === '/editor.html' ? path.join(root,'editor.html') : path.join(dist,f);
  if (f !== '/data/visits.json' && f !== '/editor.html' && !filePath.startsWith(dist + path.sep)) {
    res.writeHead(403); res.end(); return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404); res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {'Content-Type': mime[ext] || 'application/octet-stream'});
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log('Map server listening at http://127.0.0.1:' + port);
});
