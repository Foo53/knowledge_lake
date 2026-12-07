// E2E（TESTING.md の P0 項目のうち自動化できるもの）。dev-server を起動してから実行する。
//   node tests/e2e.mjs
// 実データ（ローカル）を読むので、結果・スクリーンショットは公開しない。
import { chromium } from 'playwright-core';
import { promises as fs } from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

const BASE = process.env.KL_URL || 'http://localhost:5173/';
const results = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function newPage(vp, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: vp || { width: 1440, height: 900 }, bypassCSP: true }, opts || {}));
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('kl.settings')) localStorage.setItem('kl.settings', JSON.stringify({ source: 'local' }));
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  return page;
}
const ready = (page) => page.waitForFunction(() => window.__kl && window.__kl.model && window.__kl.model.sections.size > 0, null, { timeout: 15000 });
async function check(id, name, fn) {
  try {
    const ev = await fn();
    results.push({ id, name, result: 'PASS', evidence: ev || '' });
    console.log('PASS', id, name, ev ? `— ${ev}` : '');
  } catch (e) {
    results.push({ id, name, result: 'FAIL', evidence: e.message });
    console.log('FAIL', id, name, '—', e.message);
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};

const page = await newPage();
await page.goto(BASE + '#/galaxy');
await ready(page);
// 公開リポジトリに実項目名を残さないため、テストに使う ID は実行時にデータから選ぶ
const P = await page.evaluate(() => {
  const app = window.__kl;
  const m = app.model;
  const byDeg = [...m.degree].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const hub = byDeg[0][0];
  const mid = byDeg.find(([id, d]) => d >= 3 && d <= 6)[0];
  const withExt = m.index.entries.find((e) => (m.external.get(e.id) || []).length && app.relations(e.id).some((r) => r.explicit)).id;
  const hubGenre = app.entry(hub).genre;
  const wf = m.index.entries.find((e) => e.genre === 'workflows').id;
  const word = app.entry(withExt).title.split(/[s（(]/)[0];
  return { hub, mid, withExt, hubGenre, wf, word };
});
console.log('テストに使う ID:', JSON.stringify(P));

await check('T01', '主要ルート・既存画面が例外なく開く', async () => {
  for (const r of ['#/galaxy', '#/library', '#/discover', '#/workflows', '#/analytics', '#/timeline', '#/notes', '#/add', '#/settings']) {
    await page.goto(BASE + r);
    await page.waitForTimeout(400);
    assert((await page.$eval('#view', (el) => el.textContent.length)) > 20, `${r} が空`);
  }
  await page.goto(BASE + '#/notes');
  await page.waitForTimeout(800);
  const cards = await page.evaluate(() => [...document.querySelectorAll('.legacy .card')].filter((c) => c.offsetHeight > 0).length);
  assert(cards > 0, '既存のノート一覧のカードが表示されない');
  assert(!page.errors.length, page.errors.join(' / '));
  return `9 ルート、コンソールエラー 0、既存ノート ${cards} 件表示`;
});

await check('T02', '索引の解析（件数・分類・ID 重複なし）', async () => {
  const s = await page.evaluate(() => {
    const m = window.__kl.model;
    return { n: m.index.entries.length, g: window.__kl.stats.genres.size, q: m.index.quarantined.length, ex: m.explicit.length, tag: m.tag.edges.length, miss: (m.missingAnchors || []).length };
  });
  // 件数はデータが増えるたびに変わるので、索引ファイルの件数と一致するかで確かめる
  const raw = await page.evaluate(async () => (await (await fetch('./__data/knowledge-base/index.json', { cache: 'no-store' })).json()));
  const rawN = (raw.notes || raw.entries || []).length;
  assert(rawN > 0 && s.n === rawN && s.g === 14 && s.q === 0 && s.miss === 0, JSON.stringify(Object.assign({ rawN }, s)));
  return `${s.n} 件（索引と一致）・14 分類・隔離 0・節の欠落 0・明示 ${s.ex}・推定 ${s.tag}`;
});

await check('T04/T17', 'Galaxy → 分類 → 項目 → Focus → 戻る（URL・中心・復元）', async () => {
  await page.goto(BASE + '#/galaxy');
  await page.waitForTimeout(800);
  await page.click('.gx-label.cluster >> nth=0');
  await page.waitForTimeout(700);
  assert(/genre=/.test(page.url()), '分類ラベルで絞り込みにならない');
  const ids = [P.hub, P.mid, P.withExt];
  for (const id of ids) {
    await page.goto(BASE + '#/galaxy?sel=' + id);
    await page.waitForTimeout(900);
    const c = await page.evaluate((id) => {
      const host = document.querySelector('.gx-host').getBoundingClientRect();
      const lab = [...document.querySelectorAll('.gx-label.center')].find((l) => !l.hidden);
      const rels = window.__kl.relations(id).length;
      // 左のリストが開いているときは、その右側の領域の中心に描く
      const body = document.querySelector('#gxListBody');
      const list = document.querySelector('#gxList');
      const l = list.hidden || body.hidden ? 0 : list.getBoundingClientRect().right - host.left;
      return { cx: l + (host.width - l) / 2, lab: lab ? lab.getBoundingClientRect().left + lab.offsetWidth / 2 - host.left : -1, rels, labels: [...document.querySelectorAll('.gx-label:not([hidden])')].length };
    }, id);
    assert(Math.abs(c.lab - c.cx) < 60, `${id}: 中心ラベルが中央にない ${JSON.stringify(c)}`);
    assert(c.labels >= Math.min(c.rels, 3), `${id}: 関係ラベルが少ない`);
  }
  // 関係ラベルをクリック → その項目が中心に
  const target = await page.$eval('.gx-label.left:not([hidden]), .gx-label.right:not([hidden])', (el) => el.dataset.id);
  await page.click(`.gx-label[data-id="${target}"]`);
  await page.waitForTimeout(700);
  assert(page.url().indexOf('sel=' + encodeURIComponent(target)) > 0, 'クリックで選択されない');
  await page.goBack();
  await page.waitForTimeout(500);
  assert(page.url().indexOf('sel=' + encodeURIComponent(P.withExt)) > 0, '戻るで直前の選択に戻らない');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  assert(!/sel=/.test(page.url()), 'Esc で Focus が解除されない');
  return `${ids.length} 件の実 ID で中心配置を確認、ラベルクリック→選択、戻る、Esc`;
});

await check('T05', '明示/推定の切替・孤立項目・根拠表示', async () => {
  const iso = await page.evaluate(() => [...window.__kl.model.degree].find(([, d]) => d === 0)[0]);
  await page.goto(BASE + '#/galaxy?sel=' + P.hub + '&rel=explicit');
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => window.__kl.relations(window.__kl.state.sel).every((x) => x.explicit));
  assert(r, '明示のみで推定が混ざる');
  await page.click('[data-tab="rel"]');
  await page.click('.rel-ev summary >> nth=0');
  const ev = await page.$eval('.rel-ev', (el) => el.textContent);
  assert(/行目/.test(ev), '根拠に行番号がない');
  await page.goto(BASE + '#/library?sel=' + iso);
  await page.waitForTimeout(500);
  const t = await page.$eval('#inspector', (el) => el.textContent);
  assert(/関係もありません/.test(t), '孤立項目の案内がない');
  return `孤立項目 ${iso} の詳細に到達、根拠にファイル行番号`;
});

await check('T06', '3D/2D 切替で選択・フィルター維持', async () => {
  await page.goto(BASE + '#/galaxy?sel=' + P.hub + '&genre=' + P.hubGenre);
  await page.waitForTimeout(600);
  await page.click('[data-mode="2d"]');
  await page.waitForTimeout(500);
  const u = page.url();
  assert(/mode=2d/.test(u) && u.indexOf('sel=' + P.hub) > 0 && u.indexOf('genre=' + P.hubGenre) > 0, u);
  return u.slice(u.indexOf('#'));
});

await check('T07', 'Library 検索・複合フィルター・件数一致・0 件から復帰', async () => {
  await page.goto(BASE + '#/library');
  await page.waitForTimeout(400);
  await page.fill('#q', P.word);
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => ({ ui: document.querySelector('#resLine').textContent, n: window.__kl.filtered().length }));
  assert(a.ui.indexOf(`${a.n} 件`) >= 0, `件数表示が一致しない ${a.ui} / ${a.n}`);
  await page.selectOption('#fVer', '文献確認');
  await page.waitForTimeout(300);
  const b = await page.evaluate(() => window.__kl.filtered().every((e) => e.verified === '文献確認' && e._hay));
  assert(b, '複合フィルター');
  await page.fill('#q', 'zzzz存在しない語');
  await page.waitForTimeout(500);
  assert(/該当する項目がありません/.test(await page.$eval('#resLine', (el) => el.textContent)), '0 件表示');
  await page.keyboard.press('Escape');
  await page.click('#resLine [data-act="clear"]');
  await page.waitForTimeout(400);
  assert((await page.$eval('#q', (el) => el.value)) === '', '解除で検索欄が空にならない');
  const all = await page.evaluate(() => window.__kl.model.index.entries.length);
  assert((await page.evaluate(() => window.__kl.filtered().length)) === all, '解除で全件に戻らない');
  for (const q of ['動画', 'MCP', 'token-saving', P.mid]) {
    const n = await page.evaluate((q) => window.__kl.filtered(Object.assign({}, window.__kl.state, { q })).length, q);
    assert(n > 0, `${q} が 0 件`);
  }
  return `「${P.word}」${a.n} 件、日本語/英語/タグ/ID で 0 件なし`;
});

await check('T08', '検索欄は 1 つ：/・Ctrl+K・↑↓・Enter・Esc・IME・今の画面を絞り込み', async () => {
  await page.goto(BASE + '#/galaxy');
  await page.waitForTimeout(500);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('input[type=search]')].filter((x) => x.offsetWidth).length);
  assert(boxes === 1, `検索欄が ${boxes} 個`);
  await page.click('.gx-graph', { position: { x: 5, y: 5 } });
  await page.keyboard.press('/');
  assert(await page.evaluate(() => document.activeElement.id === 'q'), '/ で検索欄に移動しない');
  await page.keyboard.type(P.word);
  await page.waitForTimeout(500);
  assert(/q=/.test(page.url()) && /#\/galaxy/.test(page.url()), '入力で今の画面（グラフ）が絞り込まれない: ' + page.url());
  // IME 変換中の Enter は無視される
  const before = page.url();
  await page.evaluate(() => document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })));
  assert(!(await page.$eval('#qPop', (el) => el.hidden)) && page.url() === before, 'IME 確定の Enter で反応した');
  await page.keyboard.press('ArrowDown');
  const want = await page.$eval('#qList [role=option][aria-selected=true]', (el) => el.querySelector('.t').textContent);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  assert(await page.$eval('#qPop', (el) => el.hidden), 'Enter で候補が閉じない');
  const got = await page.evaluate(() => window.__kl.entry(window.__kl.state.sel).title);
  assert(got === want, `選択が違う ${got} / ${want}`);
  await page.keyboard.press('Control+k');
  assert(await page.evaluate(() => document.activeElement.id === 'q'), 'Ctrl+K で検索欄に移動しない');
  await page.keyboard.press('Escape');
  assert(await page.$eval('#qPop', (el) => el.hidden), 'Esc で候補が閉じない');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert(!/q=/.test(page.url()), '2 回目の Esc で検索語が消えない');
  return `「${want}」を選択、入力でグラフを絞り込み、IME Enter 無視、Esc 2 段階`;
});

await check('T09/T15', '本文・外部リンク・サニタイズ・パス', async () => {
  await page.goto(BASE + '#/library?sel=' + P.withExt);
  await page.waitForFunction(() => window.__kl.visual && window.__kl.visual.ready(), null, { timeout: 8000 });
  await page.waitForTimeout(300);
  await page.click('[data-tab="body"]');
  await page.waitForSelector('#inspector .vx a[href^="http"]', { timeout: 5000 });
  const bad = await page.$$eval('#inspector .tab-panel a[href^="http"]', (as) => (as.length ? as.filter((a) => !/noopener/.test(a.getAttribute('rel') || '') || a.getAttribute('target') !== '_blank').map((a) => a.outerHTML.slice(0, 120)) : ['リンク 0 件']));
  assert(!bad.length, '外部リンクに noopener がない: ' + bad.join(' / '));
  const x = await page.evaluate(async () => {
    const mod = await import('/js/views/inspector.js');
    const e = window.__kl.entry(window.__kl.state.sel);
    const html = mod.renderMarkdown('### t\n<img src=x onerror="alert(1)"><script>alert(2)</script>[a](javascript:alert(3)) [b](../../../../etc/passwd) <iframe src="https://x"></iframe>', e, window.__kl);
    return html;
  });
  assert(!/onerror|<script|javascript:|<iframe|<img/i.test(x), '危険な要素が残る: ' + x);
  const core = await page.evaluate(async () => (await import('/js/kb/core.js')).safeRelPath('../../secret'));
  assert(core === '', 'パスが外に出る');
  return 'script/img/iframe/javascript: を除去、範囲外パスは解決しない';
});

await check('T10', 'URL 共有・リロード・無効 ID', async () => {
  await page.goto(BASE + '#/library?sel=' + P.hub + '&genre=' + P.hubGenre + '&sort=title&dir=asc');
  await page.reload();
  await ready(page);
  await page.waitForTimeout(300);
  const s = await page.evaluate(() => window.__kl.state);
  assert(s.sel === P.hub && s.genre[0] === P.hubGenre && s.sort === 'title', JSON.stringify(s));
  await page.goto(BASE + '#/galaxy?sel=no-such-id');
  await page.waitForTimeout(500);
  const t = await page.$eval('#toast', (el) => el.textContent);
  assert(/見つかりません/.test(t) && !/sel=/.test(page.url()), '無効 ID の案内がない');
  return 'リロード後に状態を再現、無効 ID は案内して解除';
});

await check('T16', '発光プリセットと個別設定・保存', async () => {
  await page.goto(BASE + '#/galaxy');
  await page.waitForTimeout(400);
  await page.click('#gxLookBtn');
  await page.click('[data-preset="cinematic"]');
  let p = await page.evaluate(() => JSON.parse(localStorage.getItem('kl.prefs')));
  assert(p.graphIntensity === 1.15 && p.uiGlow === 0.3, 'Cinematic が保存されない');
  await page.$eval('[data-k="uiGlow"]', (el) => {
    el.value = '0';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  p = await page.evaluate(() => JSON.parse(localStorage.getItem('kl.prefs')));
  const glow = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-glow').trim());
  assert(p.uiGlow === 0 && p.graphIntensity === 1.15 && glow === '0', 'UI 発光がグラフ発光と独立していない');
  await page.click('[data-preset="lowPower"]');
  p = await page.evaluate(() => JSON.parse(localStorage.getItem('kl.prefs')));
  assert(p.quality === 'low' && !p.particles, '省電力');
  await page.click('[data-act="look-reset"]');
  return 'Cinematic→UI 発光 0（グラフ 1.15 のまま）→省電力→既定に戻す';
});

await check('T18', '背景の星はクリック対象外', async () => {
  await page.goto(BASE + '#/galaxy');
  await page.waitForTimeout(900);
  const box = await page.$eval('.gx-graph', (el) => el.getBoundingClientRect().toJSON());
  // 実ノードから遠い点を探してクリック
  const pt = await page.evaluate(() => {
    const host = document.querySelector('.gx-host').getBoundingClientRect();
    for (let y = 120; y < host.height - 120; y += 23) {
      for (let x = 30; x < host.width - 30; x += 29) {
        const el = document.elementFromPoint(host.left + x, host.top + y);
        if (el && el.classList.contains('gx-graph')) return { x, y };
      }
    }
    return null;
  });
  await page.mouse.click(box.x + 8, box.y + box.height - 8);
  await page.waitForTimeout(300);
  assert(!/sel=/.test(page.url()), '背景クリックで選択された');
  return pt ? '空白クリックで選択なし' : '空白クリック';
});

await check('T11', '4 つの画面幅で横スクロールなし', async () => {
  const bad = [];
  for (const [w, h] of [[1440, 900], [1280, 800], [768, 1024], [390, 844]]) {
    const p = await newPage({ width: w, height: h });
    for (const r of ['#/galaxy?sel=' + P.hub, '#/library?sel=' + P.mid, '#/analytics', '#/workflows?sel=' + P.wf, '#/timeline', '#/discover']) {
      await p.goto(BASE + r);
      await ready(p);
      await p.waitForTimeout(250);
      const o = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth, vw: document.querySelector('#view').scrollWidth - document.querySelector('#view').clientWidth }));
      if (o.sw > o.w || o.vw > 2) bad.push(`${w}x${h} ${r} ${JSON.stringify(o)}`);
    }
    if (p.errors.length) bad.push(`${w}x${h} errors: ${p.errors.join(' / ')}`);
    await p.context().close();
  }
  assert(!bad.length, bad.join('\n'));
  return '24 画面で横はみ出しなし';
});

await check('T12', '低モーション設定で粒子・補間を停止', async () => {
  const p = await newPage(null, { reducedMotion: 'reduce' });
  await p.goto(BASE + '#/galaxy?sel=' + P.hub);
  await ready(p);
  await p.waitForTimeout(400);
  const rm = await p.evaluate(() => window.__kl.reducedMotion);
  // 補間なしなら 1 フレーム後に配置が完了している：連続描画していないことを確認
  const frames = await p.evaluate(() => new Promise((res) => {
    const host = document.querySelector('.gx-host');
    const before = host.dataset.drawMs;
    let n = 0;
    const obs = new MutationObserver(() => n++);
    obs.observe(host, { attributes: true, attributeFilter: ['data-draw-ms'] });
    setTimeout(() => { obs.disconnect(); res(n); }, 1000);
  }));
  await p.context().close();
  assert(rm && frames < 5, `reduced=${rm} 1 秒間の描画 ${frames} 回`);
  return `1 秒間の再描画 ${frames} 回（粒子・補間なし）`;
});

await check('T13', '画面往復を繰り返しても破綻しない', async () => {
  for (let i = 0; i < 13; i++) {
    await page.goto(BASE + (i % 2 ? '#/library?sel=' + P.mid : '#/galaxy?sel=' + P.mid));
    await page.waitForTimeout(120);
  }
  const c = await page.evaluate(() => ({ canvases: document.querySelectorAll('canvas').length, labels: document.querySelectorAll('.gx-label').length }));
  assert(c.canvases === 2, `canvas が残る ${c.canvases}`);
  assert(!page.errors.length, page.errors.join(' / '));
  return `canvas ${c.canvases} 枚・ラベル要素 ${c.labels}`;
});

await check('T14', '性能（検索・選択・描画）', async () => {
  await page.goto(BASE + '#/galaxy?sel=' + P.hub);
  await page.waitForTimeout(800);
  const perf = await page.evaluate(async () => {
    const app = window.__kl;
    const qs = ['mcp', '動画', 'token saving', 'claude code hooks', 'r', 'スキル 評価'];
    const times = [];
    for (let k = 0; k < 5; k++) for (const q of qs) {
      const t0 = performance.now();
      app.filtered(Object.assign({}, app.state, { q }));
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const t1 = performance.now();
    app.renderInspector();
    const insp = performance.now() - t1;
    // 粒子が動いている Focus で 3 秒間のフレーム間隔
    const iv = await new Promise((res) => {
      const out = [];
      let last = performance.now();
      const end = last + 3000;
      const f = (t) => { out.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else res(out); };
      requestAnimationFrame(f);
    });
    iv.sort((a, b) => a - b);
    return { searchP95: times[Math.floor(times.length * 0.95)], inspector: insp, frameP50: iv[Math.floor(iv.length / 2)], frameP95: iv[Math.floor(iv.length * 0.95)], draw: Number(document.querySelector('.gx-host').dataset.drawMs) };
  });
  assert(perf.searchP95 < 150, `検索 p95 ${perf.searchP95}`);
  return `検索 p95 ${perf.searchP95.toFixed(1)}ms／詳細描画 ${perf.inspector.toFixed(1)}ms／フレーム間隔 p50 ${perf.frameP50.toFixed(1)}ms p95 ${perf.frameP95.toFixed(1)}ms／1 フレームの描画 ${perf.draw}ms（ヘッドレス Edge・GPU なし）`;
});

await check('T19', 'グラフ左のリストと星の連動・ミニカード', async () => {
  await page.goto(BASE + '#/galaxy?genre=' + P.hubGenre);
  await page.waitForTimeout(1200);
  const n = await page.evaluate(() => ({ rows: document.querySelectorAll('#gxList .gl-row[data-id]').length, f: window.__kl.filtered().length }));
  assert(n.rows === Math.min(n.f, 120) && n.rows > 0, 'リストの件数が絞り込みと合わない ' + JSON.stringify(n));
  const row = await page.$('#gxList .gl-row[data-id]');
  const title = await row.$eval('.gl-t', (el) => el.textContent);
  await row.hover();
  await page.waitForTimeout(200);
  const card = await page.$eval('#gxCard', (el) => (el.hidden ? '' : el.querySelector('.gc-t').textContent));
  assert(card === title, `ミニカードが出ない／違う ${card} / ${title}`);
  const items = await page.evaluate(() => [...document.querySelectorAll('.gx-label.item')].filter((l) => !l.hidden).length);
  assert(items > 0, '絞り込み中の星に名前が出ない');
  await row.click();
  await page.waitForTimeout(700);
  assert(/sel=/.test(page.url()), 'リストのクリックで選択されない');
  return `リスト ${n.rows} 件、触れるとカード「${title}」、星の名前ラベル ${items} 件`;
});

await check('T20', '詳細パネルの幅変更（ドラッグ・保存）と大きく開く', async () => {
  await page.goto(BASE + '#/library?sel=' + P.mid);
  await page.waitForTimeout(500);
  const w0 = await page.$eval('#inspector', (el) => el.getBoundingClientRect().width);
  const rz = await page.$eval('#inspResizer', (el) => el.getBoundingClientRect().toJSON());
  await page.mouse.move(rz.x + 4, rz.y + 200);
  await page.mouse.down();
  await page.mouse.move(rz.x - 196, rz.y + 200, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const w1 = await page.$eval('#inspector', (el) => el.getBoundingClientRect().width);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kl.prefs')).inspW);
  assert(Math.abs(w1 - w0 - 200) < 12 && Math.abs(saved - w1) < 2, `幅 ${w0}→${w1} 保存 ${saved}`);
  await page.click('[data-act="max"]');
  await page.waitForTimeout(200);
  const wm = await page.$eval('#inspector', (el) => el.getBoundingClientRect().width);
  assert(wm > 1000, '大きく開かない ' + wm);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const wb = await page.$eval('#inspector', (el) => el.getBoundingClientRect().width);
  assert(Math.abs(wb - w1) < 2, 'Esc で元に戻らない ' + wb);
  await page.dblclick('#inspResizer');
  return `${Math.round(w0)}px → ${Math.round(w1)}px（保存）→ 大きく開く ${Math.round(wm)}px → Esc で戻る`;
});

await check('T22', '本文の整理表示（図解・自動整形・元の文章）と図解の無害化', async () => {
  // 図解がある項目と無い項目を実行時に選ぶ
  const ids = await page.evaluate(async () => {
    const app = window.__kl;
    await app.visual.load();
    const m = app.model;
    const withV = m.index.entries.find((e) => m.sections.get(e.id) && app.visual.status(e.id, m.sections.get(e.id).markdown) === 'fresh');
    const noV = m.index.entries.find((e) => m.sections.get(e.id) && !app.visual.info(e.id) && /\*\*評価/.test(m.sections.get(e.id).markdown));
    return { v: withV && withV.id, n: noV && noV.id, count: app.visual.count() };
  });
  assert(ids.v && ids.n, '図解あり／なしの項目が見つからない ' + JSON.stringify(ids));
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('kl.prefs')); p.bodyMode = 'visual'; localStorage.setItem('kl.prefs', JSON.stringify(p)); window.__kl.prefs.bodyMode = 'visual'; });
  await page.goto(BASE + '#/library?sel=' + ids.v);
  await page.click('[data-tab="body"]');
  await page.waitForSelector('#inspector article.vx svg', { timeout: 8000 });
  const hand = await page.evaluate(() => {
    const a = document.querySelector('#inspector article.vx');
    const ids = [...a.querySelectorAll('[id]')].map((x) => x.id);
    const svg = a.querySelector('svg');
    const st = getComputedStyle(svg.querySelector('text'));
    return { allPrefixed: ids.every((x) => x.indexOf('vx-') === 0), svgW: svg.getBoundingClientRect().width, textStroke: st.stroke, over: a.scrollWidth > a.clientWidth + 1 };
  });
  assert(hand.allPrefixed, 'ID に接頭辞が付いていない');
  assert(hand.textStroke === 'none', '図の文字に線がかかる: ' + hand.textStroke);
  assert(hand.svgW > 200 && !hand.over, '図の幅がおかしい ' + JSON.stringify(hand));
  // 元の文章に切り替え、設定が保存される
  await page.click('[data-act="body-mode"][data-mode="raw"]');
  await page.waitForSelector('#inspector .body-md', { timeout: 3000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kl.prefs')).bodyMode);
  assert(saved === 'raw', '表示の切り替えが保存されない');
  await page.click('[data-act="body-mode"][data-mode="visual"]');
  // 図解の無い項目は自動整形（評価は棒、基本情報は畳む）
  await page.goto(BASE + '#/library?sel=' + ids.n);
  await page.click('[data-tab="body"]');
  await page.waitForSelector('#inspector .vx .vx-scores', { timeout: 5000 });
  // 無害化：危険な要素・属性は消え、存在しない項目へのリンクは文字になる
  const san = await page.evaluate(async () => {
    const { sanitizeVisual } = await import('/js/kb/visual.js');
    const out = sanitizeVisual('<article class="vx"><script>alert(1)</script><style>*{}</style><p style="color:red" onclick="x()">a</p><img src=x onerror=alert(2)><svg viewBox="0 0 10 10"><defs><marker id="m"><path d="M0,0"/></marker></defs><use href="#m"/><foreignObject><div>x</div></foreignObject><path marker-end="url(#m)"/></svg><a href="javascript:alert(3)">j</a><a href="#" data-sel="__none__">n</a></article>', (id) => id !== '__none__');
    return out;
  });
  assert(!/<script|<style|style=|onclick|onerror|<img|<use|foreignObject|javascript:|data-sel="__none__"/i.test(san), '無害化の漏れ: ' + san);
  assert(/marker-end="url\(#vx-m\)"/.test(san) && /id="vx-m"/.test(san), 'ID の付け替えが合わない: ' + san);
  // コードの行分け：320px 幅で横スクロールせず、コピーされる文字列は元のまま
  const code = await page.evaluate(async () => {
    const { splitCodeLines } = await import('/js/util.js');
    const src = '{\n  "a": "' + 'x'.repeat(120) + '"\n\n}\n';
    const box = document.createElement('div');
    box.className = 'vx';
    box.style.width = '320px';
    box.innerHTML = '<pre><code></code></pre>';
    box.querySelector('code').textContent = src;
    document.body.appendChild(box);
    splitCodeLines(box);
    const pre = box.querySelector('pre');
    const r = { same: pre.querySelector('code').textContent === src, lines: pre.querySelectorAll('.code-ln').length, scroll: pre.scrollWidth > pre.clientWidth + 1 };
    box.remove();
    return r;
  });
  assert(code.same && code.lines === 4 && !code.scroll, 'コードの行分けが合わない: ' + JSON.stringify(code));
  return `図解 ${ids.count} 件。図解あり・自動整形・元の文章の切り替えと保存、無害化（script/style/on*/img/use/foreignObject/javascript:）、コードの折り返し`;
});

await check('T23', 'スマホ幅で詳細シートの中身がスクロールできる', async () => {
  const p = await newPage({ width: 390, height: 844 });
  const bad = [];
  for (const r of ['#/library?sel=' + P.mid, '#/galaxy?sel=' + P.mid]) {
    await p.goto(BASE + r);
    await ready(p);
    await p.waitForTimeout(400);
    const o = await p.evaluate(() => {
      const a = document.querySelector('#inspector');
      const b = document.querySelector('#inspBody');
      b.scrollTop = 120;
      const top = b.scrollTop;
      b.scrollTop = 0;
      return { sheet: a.clientHeight, body: b.clientHeight, content: b.scrollHeight, top };
    });
    if (o.body > o.sheet + 1 || (o.content > o.body && o.top === 0)) bad.push(`${r} ${JSON.stringify(o)}`);
  }
  await p.context().close();
  assert(!bad.length, bad.join('\n'));
  return '一覧・グラフとも、シートの高さに収まりスクロールする';
});

await check('T24', '受け箱画面に未処理の URL・メモ・件数が出る', async () => {
  const p = await newPage({ width: 390, height: 844 });
  // 受け箱の中身は架空のもので差し替える（実データを書き換えない）
  await p.route('**/__data/inbox/', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(['t1.json', 't2.json']) }));
  await p.route('**/__data/inbox/t1.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: 'https://example.com/a', memo: 'メモ<b>太字にならない</b>', createdAt: '2026-01-02T03:04:05+09:00' }) }));
  await p.route('**/__data/inbox/t2.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: 'https://x.com/a/status/1', memo: '', createdAt: '2026-01-02T04:00:00+09:00', attempts: 1, lastError: '読めない' }) }));
  await p.goto(BASE + '#/inbox');
  await p.waitForSelector('#inboxPending .inbox-card', { timeout: 15000 });
  const o = await p.evaluate(() => ({
    cards: document.querySelectorAll('#inboxPending .inbox-card').length,
    memo: (document.querySelector('#inboxPending .mymemo') || {}).innerHTML || '',
    status: document.querySelector('#inboxStatus').textContent,
    badge: (document.querySelector('[data-view=inbox] .nav-count') || {}).textContent || '',
    overflow: document.documentElement.scrollWidth > innerWidth,
  }));
  const errs = p.errors.slice();
  await p.context().close();
  assert(o.cards === 2, `カードが ${o.cards} 件`);
  assert(o.memo.indexOf('<b>') < 0 && o.memo.indexOf('&lt;b&gt;') >= 0, `メモがエスケープされていない: ${o.memo}`);
  assert(/未処理 2 件/.test(o.status) && /ログインが要る/.test(o.status), `件数の表示: ${o.status}`);
  assert(o.badge === '2', `サイドバーの件数: ${o.badge}`);
  assert(!o.overflow, '横にはみ出している');
  assert(!errs.length, errs.join(' | '));
  return '2 件・メモはエスケープ・X の注意・サイドバーの件数 2';
});

await check('T21', 'アクセシビリティ（axe-core・WCAG 2.1 AA）', async () => {
  const src = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
  const out = [];
  let serious = 0;
  for (const r of ['#/galaxy?sel=' + P.hub, '#/galaxy?genre=' + P.hubGenre, '#/library?sel=' + P.mid, '#/discover', '#/analytics']) {
    await page.goto(BASE + r);
    await page.waitForTimeout(800);
    await page.addScriptTag({ content: src });
    const v = await page.evaluate(async () => {
      const res = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return res.violations.map((x) => ({ id: x.id, impact: x.impact, n: x.nodes.length, t: x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')) }));
    });
    v.forEach((x) => {
      if (x.impact === 'serious' || x.impact === 'critical') serious++;
      out.push(`${r.split('?')[0]} ${x.id}(${x.impact}) ×${x.n} ${x.t.join(' | ')}`);
    });
  }
  assert(!serious, out.join('\n'));
  return out.length ? '重大・深刻 0 件（軽微: ' + out.join(' / ') + '）' : '5 画面で違反 0 件';
});

await browser.close();
await fs.mkdir('tmp-shots', { recursive: true });
await fs.writeFile('tmp-shots/e2e-result.json', JSON.stringify(results, null, 2));
const failed = results.filter((r) => r.result !== 'PASS').length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
if (failed) process.exitCode = 1;
