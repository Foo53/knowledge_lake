// 図解ツールの共通処理（Node v14 で動く）。データは読み取りだけ。
//   データの場所：--data <データリポジトリ> か環境変数 KL_DATA_DIR（既定は隣の ../knowledge_lake_data）
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizeIndex } from '../../js/kb/core.js';
import { fullModel, filesOf } from '../../js/kb/model.js';
import { hashText } from '../../js/kb/repository.js';

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function parseArgs(argv) {
  const opts = { data: process.env.KL_DATA_DIR || path.join(APP, '..', 'knowledge_lake_data'), kb: 'knowledge-base', rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--data') opts.data = argv[++i];
    else if (a === '--kb') opts.kb = argv[++i];
    else if (a.startsWith('--')) opts[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else opts.rest.push(a);
  }
  opts.data = path.resolve(opts.data);
  opts.visualDir = path.join(opts.data, 'visual');
  return opts;
}

export async function loadModel(opts) {
  const root = path.join(opts.data, opts.kb);
  const idx = normalizeIndex(JSON.parse(await fs.readFile(path.join(root, 'index.json'), 'utf8')));
  const texts = new Map();
  for (const f of filesOf(idx)) texts.set(f, await fs.readFile(path.join(root, f), 'utf8').catch(() => null));
  return { idx, model: fullModel(idx, texts) };
}

export const sourceHash = (md) => hashText(String(md || ''));

// 手作業で図解する候補：ワークフロー全件 ＋ 実用性 5・有用性 5 で評価合計 28 以上
export function tier1(idx) {
  const sum = (e) => e.scores.reduce((a, b) => a + (b || 0), 0);
  return idx.entries
    .filter((e) => e.genre === 'workflows' || (e.scores[0] === 5 && e.scores[1] === 5 && sum(e) >= 28))
    .sort((a, b) => sum(b) - sum(a) || a.id.localeCompare(b.id))
    .map((e) => e.id);
}

// 断片の先頭タグから data-id / data-src / data-made を読む
export function fragmentMeta(html) {
  const m = html.match(/<article\b[^>]*>/);
  if (!m) return null;
  const attr = (k) => (m[0].match(new RegExp(`\\s${k}="([^"]*)"`)) || [])[1] || '';
  return { tag: m[0], id: attr('data-id'), src: attr('data-src'), made: attr('data-made'), cls: attr('class') };
}
