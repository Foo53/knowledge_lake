// ローカル確認用サーバー（PC 内だけで使う）。
//   node tools/dev-server.mjs [port] [--data <データフォルダ>]
//   データフォルダは引数 --data か環境変数 KL_DATA_DIR で変えられる（既定は隣の ../knowledge_lake_data）。
// アプリを http://localhost:5173/ で配信し、/__data/ で隣のフォルダ ../knowledge_lake_data を読み書きする。
// 設定画面で「ローカル（開発用）」を選ぶと、トークン無しで手元のデータを表示できる。
import http from 'http';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const dataAt = argv.indexOf('--data');
const DATA = path.resolve(dataAt >= 0 && argv[dataAt + 1] ? argv[dataAt + 1] : process.env.KL_DATA_DIR || path.join(APP, '..', 'knowledge_lake_data'));
const PORT = Number(argv.filter((a, i) => dataAt < 0 || (i !== dataAt && i !== dataAt + 1))[0]) || 5173;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
};

// base の外に出るパスは拒否する
function safeJoin(base, rel) {
  let dec;
  try {
    dec = decodeURIComponent(rel);
  } catch (e) {
    return null;
  }
  const full = path.resolve(base, '.' + path.sep + dec);
  return full === base || full.startsWith(base + path.sep) ? full : null;
}

async function serveFile(res, file) {
  try {
    const st = await fs.stat(file);
    if (st.isDirectory()) file = path.join(file, 'index.html');
    const body = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) {
    res.writeHead(404).end('not found');
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/__data/')) {
      const rel = url.pathname.slice('/__data/'.length);
      const file = safeJoin(DATA, rel);
      if (!file) return res.writeHead(403).end();
      if (req.method === 'GET' && rel.endsWith('/')) {
        const names = await fs.readdir(file).catch(() => []);
        res.writeHead(200, { 'Content-Type': TYPES['.json'] });
        return res.end(JSON.stringify(names.filter((n) => !n.startsWith('.'))));
      }
      if (req.method === 'PUT') {
        if (!/^inbox\/[\w.-]+\.json$/.test(rel)) return res.writeHead(403).end('inbox/*.json のみ書き込めます');
        const chunks = [];
        for await (const c of req) chunks.push(c);
        await fs.writeFile(file, Buffer.concat(chunks));
        return res.writeHead(201).end();
      }
      return serveFile(res, file);
    }
    const file = safeJoin(APP, url.pathname);
    if (!file) return res.writeHead(403).end();
    return serveFile(res, file);
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`http://localhost:${PORT}/  （データ: ${DATA}）`);
  });
