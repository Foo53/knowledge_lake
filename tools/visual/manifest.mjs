// visual/*.html から visual/index.json（図解の一覧）を作り直す。手で編集しない。
//   node tools/visual/manifest.mjs
import { promises as fs } from 'fs';
import path from 'path';
import { parseArgs, fragmentMeta } from './lib.mjs';

const opts = parseArgs(process.argv.slice(2));
const files = (await fs.readdir(opts.visualDir)).filter((f) => f.endsWith('.html')).sort();
const items = {};
for (const f of files) {
  const meta = fragmentMeta(await fs.readFile(path.join(opts.visualDir, f), 'utf8'));
  const id = f.slice(0, -5);
  if (!meta || meta.id !== id || !meta.src) { console.log(`skip ${f}（先頭の <article class="vx" data-id="${id}" data-src="…"> が無い）`); continue; }
  items[id] = { src: meta.src, made: meta.made || '' };
}
await fs.writeFile(path.join(opts.visualDir, 'index.json'), JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), items }, null, 1) + '\n');
console.log(`${Object.keys(items).length} 件を visual/index.json に書きました`);
