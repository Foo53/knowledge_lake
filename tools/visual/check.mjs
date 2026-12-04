// 図解（visual/<id>.html）の検査。dev-server（http://localhost:5173）を起動しておく。
//   node tools/visual/check.mjs <id> [<id> ...]   … 指定した図解
//   node tools/visual/check.mjs --all              … visual/ のすべて
//   --shots                                        … tmp-shots/visual-check/ に 320px と 880px の画像を保存
// 検査：先頭タグとハッシュ（今の本文から作ったか）／使えないタグ・属性／元の本文の URL・コード・数値が残っているか／
//       アプリと同じ無害化で消えるものが無いか／SVG の文字の重なり・はみ出し／横へのはみ出し
import { promises as fs } from 'fs';
import path from 'path';
import { parseArgs, loadModel, sourceHash, fragmentMeta, APP } from './lib.mjs';

const opts = parseArgs(process.argv.slice(2));
const { idx, model } = await loadModel(opts);
let ids = opts.rest;
if (opts.all) ids = (await fs.readdir(opts.visualDir)).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
const base = opts.url || 'http://localhost:5173';

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const norm = (s) => decode(s).replace(/\s+/g, '').toLowerCase();

// 元の本文から「消えると困るもの」を取り出す：URL・インラインコード・数値（単位付き）
function mustKeep(md) {
  const body = md.replace(/^#{1,6} .*$/m, '').replace(/<!--[\s\S]*?-->/g, '');
  const keep = new Set();
  // URL は全角の括弧・句読点・バッククォートで終わるものとして切り出す
  (body.match(/https?:\/\/[^\s)<>|\]`（）「」、。]+/g) || []).forEach((u) => keep.add(u.replace(/[.,/]+$/, '')));
  (body.match(/`[^`\n]+`/g) || []).forEach((c) => keep.add(c.slice(1, -1)));
  // 数値は末尾が数字のもの（「4. 見出し」のような番号は除く）
  (body.match(/\d(?:[\d,.]*\d)?\s?(%|％|倍|件|人|名|秒|分|時間|日|週|か月|ヶ月|年|円|ドル|MB|GB|KB|TB|k|K|万|億|行|個|回|語|字|ms|fps|px|B|M)/g) || []).forEach((n) => keep.add(n));
  return [...keep];
}

const results = [];
for (const id of ids) {
  const r = { id, problems: [], missing: [], removed: [] };
  results.push(r);
  const e = idx.byId.get(id);
  const sec = model.sections.get(id);
  if (!e || !sec) { r.problems.push('データに無い ID か、本文の節が無い'); continue; }
  let html;
  try { html = await fs.readFile(path.join(opts.visualDir, id + '.html'), 'utf8'); } catch (err) { r.problems.push('visual/' + id + '.html が無い'); continue; }
  const meta = fragmentMeta(html);
  if (!meta || !/\bvx\b/.test(meta.cls)) r.problems.push('先頭が <article class="vx" …> ではない');
  else {
    if (meta.id !== id) r.problems.push(`data-id が ${meta.id}（ファイル名と違う）`);
    if (meta.src !== sourceHash(sec.markdown)) r.problems.push(`data-src が今の本文のハッシュ ${sourceHash(sec.markdown)} と違う（古い）`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.made)) r.problems.push('data-made（作成日 YYYY-MM-DD）が無い');
  }
  const bad = [/<script/i, /<style/i, /\sstyle=/i, /\son[a-z]+=/i, /<img/i, /<foreignObject/i, /<use\b/i, /javascript:/i, /<!DOCTYPE|<html|<head|<body/i, /<h1/i];
  bad.forEach((re) => re.test(html) && r.problems.push(`使えないもの: ${re.source}`));
  const text = norm(html);
  r.missing = mustKeep(sec.markdown).filter((k) => !text.includes(norm(k)));
}

// 表示の検査（dev-server と Edge）
const { chromium } = await import('file:///' + path.join(APP, 'node_modules/playwright-core/index.mjs').replace(/\\/g, '/'));
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
const shotDir = path.join(APP, 'tmp-shots', 'visual-check');
if (opts.shots) await fs.mkdir(shotDir, { recursive: true });
for (const r of results) {
  if (r.problems.some((p) => /無い ID|が無い$/.test(p))) continue;
  for (const w of [320, 880]) {
    await page.goto(`${base}/tools/visual/preview.html?id=${encodeURIComponent(r.id)}&w=${w}`);
    await page.waitForFunction(() => window.__report, null, { timeout: 15000 });
    const rep = await page.evaluate(() => window.__report);
    rep.problems.forEach((p) => r.problems.push(`[${w}px] ${p}`));
    if (w === 320) r.removed = rep.removed;
    if (opts.shots) await (await page.$('#frame')).screenshot({ path: path.join(shotDir, `${r.id}-${w}.png`) });
  }
}
await browser.close();

let ng = 0;
for (const r of results) {
  const probs = [...new Set(r.problems)];
  const ok = !probs.length && !r.removed.length;
  if (!ok) ng++;
  console.log(`${ok ? 'OK ' : 'NG '} ${r.id}${r.missing.length ? `  （本文の語句 ${r.missing.length} 件が図解に無い）` : ''}`);
  probs.forEach((p) => console.log('    - ' + p));
  if (r.removed.length) console.log('    - 無害化で消えるもの: ' + r.removed.join(', '));
  if (r.missing.length) console.log('    - 図解に無い語句（意図して省いたか確認）: ' + r.missing.slice(0, 20).map((m) => JSON.stringify(m)).join(' '));
}
console.log(`\n${results.length - ng}/${results.length} OK`);
if (ng) process.exitCode = 1;
