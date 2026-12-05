// Galaxy / Focus ビュー：全体俯瞰（分類ごとの星団）と、選択項目を中心にした放射状 Focus。
// 左に「いま見えている項目」のリストを置き、グラフと双方向に連動させる（リストに触れると星が光り、星に触れるとリストが光る）。
// 星にカーソルを乗せると、名前・一言説明・評価のミニカードを出す。
import { esc } from '../util.js';
import { galaxyLayout, focusLayout } from '../graph/layout.js';
import { createRenderer } from '../graph/renderer.js';
import { relLabel, REL_GROUPS as GROUPS, relGroup as groupOf } from './inspector.js';
import { filterChips, handleChipClick } from './filters.js';

let layoutCache = { index: null, edges: -1, layout: null };

function getLayout(app) {
  const m = app.model;
  if (layoutCache.index === m.index && layoutCache.edges === m.edges.length) return layoutCache.layout;
  const t0 = performance.now();
  const layout = galaxyLayout(m.index.entries, m);
  layout.ms = performance.now() - t0;
  layoutCache = { index: m.index, edges: m.edges.length, layout };
  return layout;
}

function graphData(app, layout) {
  const m = app.model;
  const degs = [...m.degree.values()].sort((a, b) => b - a);
  const hubMin = Math.max(6, degs[Math.floor(degs.length * 0.04)] || 6);
  const maxDeg = Math.max(1, degs[0] || 1);
  const nodes = m.index.entries.map((e, i) => {
    const p = layout.nodes[i];
    const g = app.genre(e.genre);
    const d = m.degree.get(e.id) || 0;
    const s = e.scores[0];
    const hub = d >= hubMin;
    const r = hub ? 3.5 + (3.5 * (d - hubMin)) / Math.max(1, maxDeg - hubMin) : s == null ? 1.8 : 1.2 + ((s - 1) / 4) * 1.8;
    return { id: e.id, genre: e.genre, color: g.star, r, hub, title: e.title, sub: `${g.short}・${e.types[0] || e.type || ''}`, x: p.x, y: p.y, z: p.z };
  });
  const clusters = layout.clusters.map((c) => Object.assign({}, c, { color: app.genre(c.genre).star }));
  const edges = app.state.rel === 'explicit' ? m.edges.filter((e) => !e.inferred) : m.edges;
  return { nodes, edges, clusters };
}

const byScore = (app) => (a, b) => (b.scores[0] || 0) - (a.scores[0] || 0) || (app.model.degree.get(b.id) || 0) - (app.model.degree.get(a.id) || 0) || (a.title < b.title ? -1 : 1);
const stars = (v) => (v == null ? '' : `<span class="gl-score" aria-label="実用性 ${v} / 5">${'★'.repeat(v)}<span class="off">${'★'.repeat(5 - v)}</span></span>`);

export function mountGalaxy(root, app) {
  const mobile = app.isMobile();
  // リストの開閉は「全体・絞り込み」と「フォーカス」で別々に覚える（フォーカスでは星に名前が出るので既定は閉）
  const listKey = () => (app.state.sel ? 'gxListFocus' : 'gxList');
  const wantOpen = () => (mobile ? false : app.state.sel ? app.prefs.gxListFocus === true : app.prefs.gxList !== false);
  let listOpen = wantOpen();
  root.innerHTML = `
    <div class="galaxy" id="galaxy">
      <div class="gx-host" id="gxHost"></div>
      <div class="gx-progress" id="gxProgress"></div>
      <div class="gx-toolbar">
        <div class="gx-head">
          <div class="gx-title"><h1 id="gxTitle">知識グラフ</h1><p id="gxSub"></p></div>
          <div class="gx-chips" id="gxChips"></div>
        </div>
        <div class="gx-tools">
          <div class="gx-focusbar" id="gxFocusbar" hidden>
            <button class="btn sm" type="button" data-act="back" title="全体表示に戻る（Esc）">← 全体に戻る</button>
            <button class="btn sm ghost" type="button" data-act="more" id="gxMore" hidden>さらに表示</button>
          </div>
          <div class="seg" role="group" aria-label="たどる深さ" id="gxHop" hidden>
            <button type="button" data-hop="1" title="直接つながる項目だけ">直接</button><button type="button" data-hop="2" title="つながりのつながりまで">2 段先まで</button>
          </div>
          <div class="seg" role="group" aria-label="表示する関係">
            <button type="button" data-rel="all" title="本文のリンク（実線）と、タグから推定した関係（破線）">関係：すべて</button><button type="button" data-rel="explicit" title="本文中で明示されたリンク（実線）だけ">明示のみ</button>
          </div>
          <div class="seg" role="group" aria-label="表示モード">
            <button type="button" data-mode="3d" title="立体（ドラッグで回転）">3D</button><button type="button" data-mode="2d" title="平面（ドラッグで移動）">2D</button>
          </div>
          <button class="btn sm" type="button" data-act="look" aria-haspopup="dialog" aria-expanded="false" id="gxLookBtn">表示設定</button>
          <button class="btn sm icon" type="button" data-act="help" aria-haspopup="dialog" aria-expanded="false" id="gxHelpBtn" title="見方と操作" aria-label="見方と操作">?</button>
        </div>
      </div>
      <section class="gx-list" id="gxList" aria-label="表示中の項目">
        <div class="gl-head"><button type="button" class="gl-toggle" data-act="list" aria-expanded="${listOpen}" aria-controls="gxListBody"><span id="gxListTitle">項目</span><span class="gl-count" id="gxListCount"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button></div>
        <div class="gl-body" id="gxListBody" ${listOpen ? '' : 'hidden'}><p class="gl-hint" id="gxListHint"></p><div id="gxListItems"></div></div>
      </section>
      <div class="gx-card" id="gxCard" hidden aria-hidden="true"></div>
      <div class="gx-controls" role="toolbar" aria-label="カメラ操作">
        <button class="btn" type="button" data-act="zin" title="ズームイン（+）" aria-label="ズームイン"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5M11 8.5v5"/></svg></button>
        <button class="btn" type="button" data-act="zout" title="ズームアウト（-）" aria-label="ズームアウト"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5"/></svg></button>
        <span class="sep"></span>
        <button class="btn" type="button" data-act="center" title="選択中の項目（なければ全体）に視点を合わせる（F）"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg><span class="lbl">中心へ</span></button>
        <button class="btn" type="button" data-act="reset" title="全体が見える視点に戻す（R）"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4"/></svg><span class="lbl">全体を表示</span></button>
        <button class="btn" type="button" data-act="full" title="全画面"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg><span class="lbl">全画面</span></button>
      </div>
      <div class="popover" id="gxLook" role="dialog" aria-label="表示設定" hidden></div>
      <div class="popover help" id="gxHelp" role="dialog" aria-label="見方と操作" hidden></div>
      <p class="sr-only" id="gxSr" aria-live="polite"></p>
    </div>`;
  const $ = (sel) => root.querySelector(sel);
  const host = $('#gxHost');
  const listEl = $('#gxList');
  let r;
  let qualityOverride = null;
  try {
    r = createRenderer(host, {
      hoverLabel: false,
      onSelect: (id) => app.select(id),
      onHover: (id) => showCard(id),
      onCluster: (g) => {
        const s = app.state;
        const only = s.genre.length === 1 && s.genre[0] === g;
        app.go({ sel: '', cl: '', genre: only && !s.sel ? [] : [g], page: 1 });
      },
      onBackground: () => {
        if (!app.state.sel && app.state.cl) app.go({ cl: '' });
      },
      onQualityDrop: () => {
        qualityOverride = 'low';
        applyLook();
        app.toast('描画が重いため画質を下げました（表示設定で戻せます）', 'warn');
      },
    });
  } catch (e) {
    return fallback(root, app, e.message);
  }
  r.canvas.setAttribute('aria-label', '知識グラフ');
  let savedCam = null;
  let lastSel = null;
  let lastView = null;

  function applyLook() {
    const p = app.prefs;
    r.setAppearance({ graphIntensity: p.graphIntensity, particles: p.particles, quality: qualityOverride || p.quality, reduced: app.reducedMotion });
  }

  function buildGraph() {
    const layout = getLayout(app);
    r.setGraph(graphData(app, layout));
    return layout;
  }
  let layout = buildGraph();

  function computeView(s) {
    const filteredList = app.hasFilters() ? app.filtered(s) : null;
    const filtered = filteredList ? new Set(filteredList.map((e) => e.id)) : null;
    const v = { mode: s.mode, selected: s.sel || null, cluster: s.cl || null, filtered, related: new Map(), focus: null, labelIds: null };
    if (filteredList && !s.sel && filteredList.length <= 150) {
      // 名前を出す星は、新着（まだ開いていない項目）を優先し、次に実用性の高い順
      const fresh = (e) => (app.isNew(e.id) ? 1 : 0);
      const byS = byScore(app);
      v.labelIds = filteredList.slice().sort((a, b) => fresh(b) - fresh(a) || byS(a, b)).slice(0, 40).map((e) => e.id);
    }
    v.filteredList = filteredList;
    v.newIds = app.newIds();
    v.newGenres = app.newGenres();
    if (s.sel && app.entry(s.sel)) {
      const rels = app.relations(s.sel);
      const limit = 30 + s.more * 30;
      const first = rels.slice(0, limit);
      first.forEach((rel) => {
        const o = app.entry(rel.other);
        v.related.set(rel.other, { explicit: rel.explicit, weight: rel.weight, dir: rel.items.some((i) => i.dir === 'out') ? 'out' : 'in', label: `${relLabel(rel)}・${app.genre(o.genre).short}` });
      });
      let second = null;
      if (s.hop === 2) {
        second = new Map();
        first.forEach((rel) => second.set(rel.other, app.relations(rel.other).map((x) => x.other).filter((id) => id !== s.sel)));
      }
      v.focus = focusLayout(layout, s.sel, first, { limit, hop: s.hop, second });
      v.focus.total = rels.length;
      v.focus.shown = first.length;
    }
    return v;
  }

  // ---- 左のリスト ----
  function row(e, meta) {
    const g = app.genre(e.genre);
    return `<li><button type="button" class="gl-row" data-id="${esc(e.id)}" aria-current="${e.id === app.state.sel}">
      <span class="gdot${g.doc ? ' sq' : ''}" style="--g:${g.ui}"></span><span class="gl-t">${app.newMark(app.isNew(e.id))}${esc(e.title)}</span><span class="gl-m">${meta}</span></button></li>`;
  }
  function renderList(s, v) {
    const m = app.model;
    let title = '';
    let count = '';
    let hint = '';
    let html = '';
    const e = s.sel ? app.entry(s.sel) : null;
    if (e) {
      const rels = app.relations(e.id);
      title = 'つながる項目';
      count = String(rels.length);
      hint = rels.length ? '名前に触れると星が光ります。押すとその項目に移動します。' : (m.sections.size ? 'この項目には、明示リンクもタグの重なりもありません。' : '本文を解析中です…');
      const groups = new Map(GROUPS.map(([k]) => [k, []]));
      rels.forEach((rel) => {
        const o = app.entry(rel.other);
        if (o) groups.get(groupOf(rel)).push({ o, rel });
      });
      html = GROUPS.filter(([k]) => groups.get(k).length).map(([k, label, desc]) => `<div class="gl-group"><h3 title="${esc(desc)}"><span class="gl-ln ${k === 'tag_similarity' ? 'dash' : ''}"></span>${esc(label)}<small>${groups.get(k).length}</small></h3>
        <ul>${groups.get(k).map(({ o }) => row(o, esc(app.genre(o.genre).short))).join('')}</ul></div>`).join('');
    } else if (v.filteredList) {
      const isNew = (x) => (app.isNew(x.id) ? 1 : 0);
      const byS = byScore(app);
      // 新着（まだ開いていない項目）を先頭に
      const list = v.filteredList.slice().sort((a, b) => isNew(b) - isNew(a) || byS(a, b));
      title = '該当する項目';
      count = String(list.length);
      hint = list.length ? '実用性の高い順。名前に触れると星が光り、押すと関係を表示します。' : '該当する項目がありません。上の条件を外してください。';
      html = `<ul>${list.slice(0, 120).map((x) => row(x, stars(x.scores[0]))).join('')}</ul>${list.length > 120 ? `<button class="btn sm ghost gl-more" type="button" data-act="to-library">一覧で全 ${list.length} 件を見る →</button>` : ''}`;
    } else {
      const counts = app.stats.genres;
      title = '分類';
      count = String(counts.size);
      hint = '分類を選ぶと、その星団に近づいて中の項目がここに並びます。';
      const ids = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
      const fresh = app.newGenres();
      if (fresh.size) hint += ` ★ は新着（まだ開いていない項目）がある分類です。`;
      html = `<ul>${ids.map((id) => {
        const g = app.genre(id);
        return `<li><button type="button" class="gl-row" data-genre="${esc(id)}"${fresh.get(id) ? ` title="新着 ${fresh.get(id)} 件"` : ''}><span class="gdot${g.doc ? ' sq' : ''}" style="--g:${g.ui}"></span><span class="gl-t">${app.newMark(fresh.has(id))}${esc(g.name)}</span><span class="gl-m mono">${counts.get(id)}</span></button></li>`;
      }).join('')}</ul>`;
    }
    $('#gxListTitle').textContent = title;
    $('#gxListCount').textContent = count;
    $('#gxListHint').textContent = hint;
    $('#gxListItems').innerHTML = html;
    const sideShown = window.matchMedia('(min-width: 1200px)').matches && !document.getElementById('shell').classList.contains('no-side');
    listEl.hidden = !e && !v.filteredList && sideShown;
  }

  // ---- ミニカード ----
  let cardId = null;
  function showCard(id) {
    const card = $('#gxCard');
    root.querySelectorAll('.gl-row.hot').forEach((x) => x.classList.remove('hot'));
    cardId = id;
    if (!id) {
      card.hidden = true;
      return;
    }
    const row = root.querySelector(`.gl-row[data-id="${CSS.escape(id)}"]`);
    if (row) {
      row.classList.add('hot');
      if (!row.matches(':hover') && !$('#gxListBody').hidden) row.scrollIntoView({ block: 'nearest' });
    }
    const e = app.entry(id);
    const p = r.screenPos(id);
    if (!e || !p || id === app.state.sel) {
      card.hidden = true;
      return;
    }
    const g = app.genre(e.genre);
    const rel = app.state.sel ? app.relations(app.state.sel).find((x) => x.other === id) : null;
    const deg = app.model.degree.get(id) || 0;
    card.innerHTML = `<div class="gc-g"><span class="gdot${g.doc ? ' sq' : ''}" style="--g:${g.ui}"></span>${esc(g.short)}${e.types[0] ? `・${esc(e.types[0])}` : ''}</div>
      <div class="gc-t">${esc(e.title)}</div>
      ${e.oneLine ? `<div class="gc-s">${esc(e.oneLine)}</div>` : ''}
      <div class="gc-m">${e.scores[0] != null ? `<span>実用性 ${stars(e.scores[0])}</span>` : ''}<span class="ver ver-${esc(e.verified)}">${esc(e.verified)}</span><span>関係 ${deg} 件</span></div>
      ${rel ? `<div class="gc-r">${esc(relLabel(rel))}</div>` : ''}
      <div class="gc-h">クリックで、この項目を中心に関係を表示</div>`;
    card.hidden = false;
    const W = host.clientWidth;
    const H = host.clientHeight;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let x = p.x + 18;
    if (x + cw > W - 8) x = p.x - 18 - cw;
    let y = p.y - 20;
    y = Math.max(8, Math.min(y, H - ch - 8));
    card.style.transform = `translate(${Math.round(Math.max(8, x))}px,${Math.round(y)}px)`;
  }

  function chrome(s, v) {
    const m = app.model;
    const total = m.index.entries.length;
    const e = s.sel ? app.entry(s.sel) : null;
    $('#gxTitle').textContent = e ? e.title : '知識グラフ';
    $('#gxTitle').title = e ? e.title : '';
    $('#gxSub').textContent = e
      ? `とつながる ${v.focus.total} 件${v.focus.total > v.focus.shown ? `（うち ${v.focus.shown} 件を表示）` : ''}${s.hop === 2 ? '＋その先' : ''}。実線は本文のリンク、破線はタグからの推定です。`
      : v.filtered
        ? `${v.filtered.size} 件が該当（ほかの星は暗く表示）`
        : `星 1 つが 1 件のナレッジ（全 ${total} 件）。分類を選ぶか、星に触れてみてください。`;
    $('#gxChips').innerHTML = e ? '' : filterChips(app);
    $('#gxFocusbar').hidden = !e;
    $('#gxHop').hidden = !e;
    if (e) {
      const more = $('#gxMore');
      more.hidden = !(v.focus.total > v.focus.shown);
      more.textContent = `さらに表示（+${Math.min(30, v.focus.total - v.focus.shown)}）`;
    }
    root.querySelectorAll('[data-hop]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.hop) === s.hop)));
    root.querySelectorAll('[data-rel]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rel === s.rel)));
    root.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === s.mode)));
    renderList(s, v);
    const desc = e
      ? `フォーカス表示。中心は ${e.title}。関係 ${v.focus.total} 件のうち ${v.focus.shown} 件を表示。左のリストと詳細パネルに一覧があります。`
      : `知識グラフの全体表示。${total} 件、${app.stats.genres.size} 分類。分類を選ぶとその星団へ移動します。`;
    r.canvas.setAttribute('aria-label', desc);
    $('#gxSr').textContent = desc;
    reserve();
  }

  // ラベルを置かない領域（ツールバー・リスト・操作バー）をレンダラーに渡す
  function reserve() {
    const hr = host.getBoundingClientRect();
    const rects = [];
    root.querySelectorAll('.gx-title, .gx-chips:not(:empty), .gx-tools > :not([hidden]), .gx-list, .gx-controls').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.width) rects.push([b.left - hr.left - 4, b.top - hr.top - 4, b.right - hr.left + 4, b.bottom - hr.top + 4]);
    });
    r.setReserved(rects);
    // 左のリスト・下の詳細シートに隠れない領域の中心にグラフを描く
    const lb = listEl.hidden || $('#gxListBody').hidden ? null : listEl.getBoundingClientRect();
    const left = !mobile && lb && lb.width ? Math.max(0, lb.right - hr.left) : 0;
    const insp = document.getElementById('inspector');
    const ib = insp ? insp.getBoundingClientRect() : null;
    const bottom = mobile && ib && ib.height ? Math.max(0, hr.bottom - ib.top) : 0;
    r.setInset(left, bottom);
  }
  const ro = new ResizeObserver(() => reserve());
  ro.observe(host);
  ro.observe($('#gxList'));
  ro.observe(document.getElementById('inspector'));

  function helpPanel() {
    $('#gxHelp').innerHTML = `<h3>見方と操作</h3>
      <dl class="help-dl">
        <dt><span class="ln"></span></dt><dd>明示リンク：本文で「関係あり」と書かれたもの（確か）</dd>
        <dt><span class="ln dash"></span></dt><dd>推定：珍しいタグを共有している（目安）</dd>
        <dt><span class="ln ring"></span></dt><dd>リング・目盛りは飾り（関係ではない）</dd>
        <dt><span class="dotx"></span></dt><dd>星の大きさ：実用性。関係の多い項目は大きめ</dd>
      </dl>
      <ul class="help-ops">
        <li><b>星に触れる</b>：名前と概要のカード</li>
        <li><b>星をクリック</b>：その項目を中心に関係を表示</li>
        <li><b>ドラッグ</b>：回転（2D は移動）／<b>Shift・右ドラッグ</b>：移動</li>
        <li><b>ホイール・ピンチ</b>：ズーム／<b>R</b>：全体／<b>Esc</b>：戻る</li>
        <li><b>/ または Ctrl+K</b>：上の検索欄へ</li>
      </ul>
      <div class="row"><span></span><button class="btn sm" type="button" data-act="help-close">閉じる</button></div>`;
  }

  function lookPanel() {
    const p = app.prefs;
    const pop = $('#gxLook');
    const pb = (k, label) => `<button class="btn sm" type="button" data-preset="${k}" aria-pressed="${p.preset === k}">${label}</button>`;
    pop.innerHTML = `<h3>表示設定</h3>
      <div class="presets">${pb('soft', 'Soft')}${pb('balanced', 'Balanced（既定）')}${pb('cinematic', 'Cinematic')}${pb('lowPower', '省電力')}</div>
      <label>グラフの発光 <span class="row"><input type="range" min="0" max="1.25" step="0.05" value="${p.graphIntensity}" data-k="graphIntensity"><span class="mono">${p.graphIntensity.toFixed(2)}</span></span></label>
      <label>UI の発光 <span class="row"><input type="range" min="0" max="0.45" step="0.05" value="${p.uiGlow}" data-k="uiGlow"><span class="mono">${p.uiGlow.toFixed(2)}</span></span></label>
      <div class="row" style="margin:8px 0"><label style="display:flex;margin:0;align-items:center;gap:6px"><input type="checkbox" data-k="particles" ${p.particles ? 'checked' : ''}> 粒子（選択中の明示関係のみ）</label></div>
      <label>画質 <select class="field" data-k="quality">
        <option value="auto" ${p.quality === 'auto' ? 'selected' : ''}>自動（重いと下げる）</option>
        <option value="high" ${p.quality === 'high' ? 'selected' : ''}>高</option>
        <option value="low" ${p.quality === 'low' ? 'selected' : ''}>低（ハロー・粒子を省略）</option></select></label>
      <p class="small muted">${app.reducedMotion ? '端末の「視差効果を減らす」設定により、粒子・カメラ補間を止めています。' : '値は描画上の係数です。設定はこの端末に保存されます。'}</p>
      <div class="row"><button class="btn sm ghost" type="button" data-act="look-reset">既定に戻す</button><button class="btn sm" type="button" data-act="look-close">閉じる</button></div>`;
  }
  function togglePop(id, btnId, fill) {
    const other = id === '#gxLook' ? ['#gxHelp', '#gxHelpBtn'] : ['#gxLook', '#gxLookBtn'];
    $(other[0]).hidden = true;
    $(other[1]).setAttribute('aria-expanded', 'false');
    const pop = $(id);
    pop.hidden = !pop.hidden;
    $(btnId).setAttribute('aria-expanded', String(!pop.hidden));
    if (!pop.hidden) {
      fill();
      pop.querySelector('button').focus();
    }
  }
  function closePop(id, btnId) {
    $(id).hidden = true;
    $(btnId).setAttribute('aria-expanded', 'false');
    $(btnId).focus();
  }

  function update(prev) {
    const s = app.state;
    const v = computeView(s);
    const selChanged = !prev || prev.sel !== s.sel;
    const layoutChanged = selChanged || prev.hop !== s.hop || prev.more !== s.more || prev.rel !== s.rel;
    if (prev && prev.rel !== s.rel) layout = buildGraph();
    if (prev && prev.mode !== s.mode) r.setView({ mode: s.mode });
    // Focus に入る前の視点を覚えておき、戻るときに復元する
    if (selChanged && s.sel && !lastSel) savedCam = Object.assign(r.camera, { mode: s.mode });
    const vv = Object.assign({}, v);
    delete vv.filteredList;
    if (!layoutChanged) delete vv.focus;
    r.setView(vv, { animate: Boolean(prev) });
    if (layoutChanged || !prev) {
      if (s.sel) r.focusCamera();
      else if (prev && prev.sel && savedCam && savedCam.mode === s.mode) {
        const c = Object.assign({}, savedCam);
        delete c.mode;
        r.animateCamera(c);
        savedCam = null;
      } else if (prev && prev.sel) {
        r.fitAll();
        savedCam = null;
      } else if (!prev) {
        if (s.genre.length === 1) r.zoomToCluster(s.genre[0]);
        else if (s.cl) r.zoomToCluster(s.cl);
        else r.fitAll();
      }
    }
    // 分類を 1 つだけ選んだらその星団に寄る。外したら全体に戻る。
    const gKey = s.genre.join(',');
    if (prev && !s.sel && lastView !== null && lastView !== gKey) {
      if (s.genre.length === 1) r.zoomToCluster(s.genre[0]);
      else if (!s.cl) r.fitAll();
    }
    if (prev && prev.cl !== s.cl && !s.sel) {
      if (s.cl) r.zoomToCluster(s.cl);
      else if (s.genre.length !== 1) r.fitAll();
    }
    if (prev && prev.mode !== s.mode && !s.sel) r.fitAll();
    if (selChanged && prev && Boolean(prev.sel) !== Boolean(s.sel)) {
      listOpen = wantOpen();
      $('#gxListBody').hidden = !listOpen;
      root.querySelector('[data-act="list"]').setAttribute('aria-expanded', String(listOpen));
    }
    lastSel = s.sel || null;
    lastView = gKey;
    showCard(null);
    chrome(s, v);
  }

  const gx = root.querySelector('.galaxy');
  gx.addEventListener('click', (ev) => {
    if (handleChipClick(ev, app)) return;
    const rowEl = ev.target.closest('.gl-row');
    if (rowEl) {
      if (rowEl.dataset.genre) app.go({ genre: [rowEl.dataset.genre], page: 1 });
      else app.select(rowEl.dataset.id);
      return;
    }
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.hop) return app.go({ hop: Number(b.dataset.hop) }, { replace: true });
    if (b.dataset.rel) return app.go({ rel: b.dataset.rel }, { replace: true });
    if (b.dataset.mode) return app.go({ mode: b.dataset.mode }, { replace: true });
    if (b.dataset.preset) {
      app.setPreset(b.dataset.preset);
      qualityOverride = null;
      lookPanel();
      return;
    }
    const act = b.dataset.act;
    if (act === 'back') app.select('');
    else if (act === 'more') app.go({ more: app.state.more + 1 }, { replace: true });
    else if (act === 'list') {
      listOpen = !listOpen;
      $('#gxListBody').hidden = !listOpen;
      b.setAttribute('aria-expanded', String(listOpen));
      if (!mobile) {
        app.prefs[listKey()] = listOpen;
        app.savePrefs();
      }
      reserve();
    } else if (act === 'to-library') app.go({ view: 'library', page: 1 });
    else if (act === 'zin') r.zoomBy(0.8);
    else if (act === 'zout') r.zoomBy(1.25);
    else if (act === 'center') (app.state.sel ? r.focusCamera() : app.state.genre.length === 1 ? r.zoomToCluster(app.state.genre[0]) : r.fitAll());
    else if (act === 'reset') r.fitAll();
    else if (act === 'full') {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (gx.requestFullscreen) gx.requestFullscreen();
    } else if (act === 'look') togglePop('#gxLook', '#gxLookBtn', lookPanel);
    else if (act === 'help') togglePop('#gxHelp', '#gxHelpBtn', helpPanel);
    else if (act === 'look-close') closePop('#gxLook', '#gxLookBtn');
    else if (act === 'help-close') closePop('#gxHelp', '#gxHelpBtn');
    else if (act === 'look-reset') {
      app.setPreset('balanced');
      app.prefs.quality = 'auto';
      qualityOverride = null;
      app.savePrefs();
      applyLook();
      lookPanel();
    }
  });
  // リストに触れる／フォーカスすると、対応する星を光らせる
  const hoverRow = (ev) => {
    const rowEl = ev.target.closest && ev.target.closest('.gl-row[data-id]');
    if (rowEl && rowEl.dataset.id !== cardId) r.hover(rowEl.dataset.id);
  };
  listEl.addEventListener('mouseover', hoverRow);
  listEl.addEventListener('focusin', hoverRow);
  listEl.addEventListener('mouseleave', () => r.hover(null));
  listEl.addEventListener('focusout', (ev) => {
    if (!listEl.contains(ev.relatedTarget)) r.hover(null);
  });
  r.canvas.addEventListener('pointerdown', () => showCard(null));
  $('#gxLook').addEventListener('input', (ev) => {
    const k = ev.target.dataset.k;
    if (!k) return;
    const p = app.prefs;
    if (k === 'particles') p.particles = ev.target.checked;
    else if (k === 'quality') {
      p.quality = ev.target.value;
      qualityOverride = null;
    } else {
      p[k] = Number(ev.target.value);
      ev.target.nextElementSibling.textContent = p[k].toFixed(2);
    }
    p.preset = 'custom';
    app.savePrefs();
    app.applyAppearance();
    root.querySelectorAll('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
  });
  r.canvas.addEventListener('keydown', (ev) => {
    if (ev.key === 'r' || ev.key === 'R') r.fitAll();
    if (ev.key === 'f' || ev.key === 'F') (app.state.sel ? r.focusCamera() : r.fitAll());
  });

  applyLook();
  update(null);

  return {
    name: 'galaxy',
    update,
    appearance: applyLook,
    escape() {
      for (const [id, btn] of [['#gxLook', '#gxLookBtn'], ['#gxHelp', '#gxHelpBtn']]) {
        if (!$(id).hidden) {
          closePop(id, btn);
          return true;
        }
      }
      return false;
    },
    progress(done, total) {
      const el = $('#gxProgress');
      if (el) el.innerHTML = done < total ? '<div class="loading-bar"></div>' : '';
    },
    dataChanged() {
      layout = buildGraph();
      $('#gxProgress').innerHTML = '';
      const s = app.state;
      const v = computeView(s);
      const vv = Object.assign({}, v);
      delete vv.filteredList;
      r.setView(vv, { animate: false });
      // 本文の解析で配置が変わるので、分類を選んでいるときはその星団に寄り直す
      if (!s.sel && s.genre.length === 1) r.zoomToCluster(s.genre[0]);
      chrome(s, v);
    },
    renderer: r,
    dispose() {
      ro.disconnect();
      r.dispose();
    },
  };
}

function fallback(root, app, reason) {
  const list = app.model.index.entries.slice().sort((a, b) => (app.model.degree.get(b.id) || 0) - (app.model.degree.get(a.id) || 0)).slice(0, 40);
  root.innerHTML = `<div class="fallback-list"><div class="notice err">グラフを描画できません（${esc(reason)}）。一覧と詳細は使えます。</div>
    <h2>関係の多い項目</h2><ul>${list.map((e) => `<li><a href="#/library?sel=${encodeURIComponent(e.id)}">${esc(e.title)}</a></li>`).join('')}</ul></div>`;
  return { name: 'galaxy', update() {}, dispose() {} };
}
