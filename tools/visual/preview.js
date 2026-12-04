// 図解の断片をアプリと同じ CSS・同じ無害化で表示し、検査結果を window.__report に置く（check.mjs が読む）
import { sanitizeVisual } from '../../js/kb/visual.js';
import { splitCodeLines } from '../../js/util.js';

const q = new URLSearchParams(location.search);
const id = q.get('id');
const w = Number(q.get('w')) || 380;
const frame = document.getElementById('frame');
frame.style.width = w + 32 + 'px'; // 中身の幅が w になる（左右の余白 16px）

function countTags(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  const c = {};
  t.content.querySelectorAll('*').forEach((el) => {
    c[el.tagName.toLowerCase()] = (c[el.tagName.toLowerCase()] || 0) + 1;
    [...el.attributes].forEach((a) => (c['@' + a.name] = (c['@' + a.name] || 0) + 1));
  });
  return c;
}

async function run() {
  const report = { id, width: w, problems: [], removed: [] };
  const idx = await (await fetch('/__data/knowledge-base/index.json')).json();
  const ids = new Set(idx.entries.map((e) => e.id));
  const res = await fetch(`/__data/visual/${encodeURIComponent(id)}.html`);
  if (!res.ok) throw new Error(`visual/${id}.html が読めません（${res.status}）`);
  const raw = await res.text();
  const missing = [];
  const clean = sanitizeVisual(raw, (x) => (ids.has(x) ? true : (missing.push(x), false)));
  if (missing.length) report.problems.push(`data-sel の ID がデータに無い: ${missing.join(', ')}`);
  // 無害化で消えたもの（タグ・属性）。id は接頭辞付きに変わるだけなので数だけ比べる
  const a = countTags(raw);
  const b = countTags(clean);
  Object.keys(a).forEach((k) => {
    if (k === 'a' || k === '@href' || k === '@target' || k === '@rel' || k === '@title') return;
    if ((b[k] || 0) < a[k]) report.removed.push(`${k} ${a[k]}→${b[k] || 0}`);
  });
  frame.innerHTML = clean;
  splitCodeLines(frame); // アプリと同じくコードを 1 行ずつ折り返す
  const art = frame.querySelector('article.vx');
  if (!art) report.problems.push('先頭が <article class="vx"> ではない');
  await document.fonts.ready;
  // SVG：文字のはみ出し・重なり・箱からのはみ出し（回転した文字は除く）
  frame.querySelectorAll('svg').forEach((svg, si) => {
    const vb = svg.viewBox.baseVal;
    if (!vb || !vb.width) report.problems.push(`svg${si}: viewBox が無い`);
    if (!svg.querySelector('title')) report.problems.push(`svg${si}: <title> が無い`);
    const texts = [...svg.querySelectorAll('text')].filter((t) => !t.closest('[transform*="rotate"]') && !/rotate/.test(t.getAttribute('transform') || '')).map((t) => ({ r: t.getBBox(), s: t.textContent.trim() }));
    texts.forEach(({ r, s }) => {
      if (vb && vb.width && (r.x < vb.x - 1 || r.y < vb.y - 1 || r.x + r.width > vb.x + vb.width + 1 || r.y + r.height > vb.y + vb.height + 1)) report.problems.push(`svg${si}: viewBox の外に出る「${s}」`);
    });
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const p = texts[i].r;
        const r = texts[j].r;
        if (p.x < r.x + r.width - 1 && r.x < p.x + p.width - 1 && p.y < r.y + r.height - 3 && r.y < p.y + p.height - 3) report.problems.push(`svg${si}: 文字が重なる「${texts[i].s}」と「${texts[j].s}」`);
      }
    }
    const rects = [...svg.querySelectorAll('rect')].map((x) => x.getBBox());
    texts.forEach(({ r, s }) => {
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      const box = rects.filter((x) => cx > x.x && cx < x.x + x.width && cy > x.y && cy < x.y + x.height).sort((x, y) => x.width * x.height - y.width * y.height)[0];
      if (box && (r.x < box.x + 2 || r.x + r.width > box.x + box.width - 2)) report.problems.push(`svg${si}: 枠からはみ出す「${s}」`);
    });
    // 画面上の文字の大きさ（縮小で 9px 未満になると読めない）
    const scale = svg.getBoundingClientRect().width / (vb && vb.width ? vb.width : 1);
    if (scale < 0.8) report.problems.push(`svg${si}: この幅では ${Math.round(scale * 100)}% に縮小される（viewBox の幅 ${vb.width} を 400 以下に）`);
  });
  // 横にはみ出す要素（表とコードは横スクロール可なので除く）
  if (art && art.scrollWidth > art.clientWidth + 1) {
    const wide = [...art.querySelectorAll('*')].filter((el) => !el.closest('pre,.vx-wrap,svg') && el.getBoundingClientRect().right > art.getBoundingClientRect().right + 1).slice(0, 3);
    report.problems.push(`横にはみ出す: ${wide.map((x) => x.tagName.toLowerCase() + (x.className ? '.' + String(x.className).split(' ')[0] : '')).join(', ')}`);
  }
  return report;
}

run()
  .then((r) => (window.__report = r))
  .catch((e) => (window.__report = { id, width: w, problems: ['読み込み失敗: ' + e.message], removed: [] }))
  .then((r) => (document.getElementById('report').textContent = JSON.stringify(r, null, 1)));
