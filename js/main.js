// 起動・状態・ルーティング。ビュー（Galaxy / Library / Discover / Workflows / Analytics / Timeline）と
// 既存のノート画面（#/notes, #/note/:id, #/add, #/inbox, #/settings）を同じシェルの中で切り替える。
import { $, $$, toast, esc } from './util.js';
import { getSettings, isConfigured, backend, data as notesData, loadCached, refresh, refreshInboxCount, flushQueue } from './store.js';
import { parseHash, toHash, emptyState, hasFilters, clearFilters, loadPrefs, savePrefs, PRESETS } from './state.js';
import { loadKnowledge } from './kb/repository.js';
import { createVisualStore } from './kb/visual.js';
import { relationsOf, normText, stats } from './kb/core.js';
import { GENRES, genreInfo } from './kb/genres.js';
import { searchEntries } from './kb/search.js';
import { renderInspector } from './views/inspector.js';
import { mountGalaxy } from './views/galaxy.js';
import { mountLibrary } from './views/library.js';
import { mountAnalytics } from './views/analytics.js';
import { mountTimeline } from './views/timeline.js';
import { mountWorkflows } from './views/workflows.js';
import { mountSearch } from './views/search.js';
import { renderList } from './views/list.js';
import { renderDetail } from './views/detail.js';
import { renderAdd, takeShareParams } from './views/add.js';
import { renderInbox, updateInboxBadge } from './views/inbox.js';
import { renderSettings } from './views/settings.js';
import { renderHelp } from './views/help.js';

const shell = $('#shell');
const viewEl = $('#view');
const inspAside = $('#inspector');
const inspEl = $('#inspBody');
const MOBILE = () => window.matchMedia('(max-width: 767px)').matches;
const NARROW = () => window.matchMedia('(max-width: 1199px)').matches;

export const app = {
  state: emptyState(),
  prefs: loadPrefs(),
  model: null, // 関係抽出済みのモデル（最初は索引だけ、本文の解析後に置き換わる）
  loading: { phase: 'idle', done: 0, total: 0, error: null },
  bodies: null, // 検索用の正規化済み本文 Map(id -> text)
  view: null, // 現在のビュー { name, update(state), dispose() }
  relCache: new Map(),
};

// ---------- 状態の更新 ----------
export function go(patch, opts) {
  const o = Object.assign({ replace: false }, opts || {});
  const next = Object.assign({}, app.state, patch);
  if (patch.view && patch.view !== app.state.view && !('page' in patch)) next.page = 1;
  const hash = toHash(next);
  if (hash === location.hash) return render();
  if (o.replace) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
  render();
}
app.go = go;

app.select = (id, opts) => {
  const o = Object.assign({}, opts || {});
  if (id) {
    const r = app.prefs.recent.filter((x) => x !== id);
    r.unshift(id);
    app.prefs.recent = r.slice(0, 30);
    app.prefs.inspector = true;
    savePrefs(app.prefs);
  }
  go(Object.assign({ sel: id || '', more: 0 }, o.view ? { view: o.view } : {}), { replace: Boolean(o.replace) });
};

app.toggleFavorite = (id) => {
  const f = app.prefs.favorites;
  const i = f.indexOf(id);
  if (i >= 0) f.splice(i, 1);
  else f.unshift(id);
  savePrefs(app.prefs);
  render();
  return i < 0;
};
app.isFavorite = (id) => app.prefs.favorites.indexOf(id) >= 0;

app.entry = (id) => (app.model ? app.model.index.byId.get(id) : null);

// ---------- 新着（まだ開いていない新しい項目） ----------
// 索引の added（build-index.mjs が新しく加わった項目に付ける日付）がある項目のうち、この端末でまだ開いていないもの。
// 開いた（選択した）ら既読として端末に保存する。
let newCache = null; // { key, ids:Set, genres:Map(genre -> 件数) }
function newInfo() {
  const m = app.model;
  const key = (m ? m.index.entries.length + ':' + m.index.generatedAt : '') + '|' + app.prefs.seenNew.length;
  if (newCache && newCache.key === key) return newCache;
  const seen = new Set(app.prefs.seenNew);
  const ids = new Set();
  const genres = new Map();
  if (m) {
    m.index.entries.forEach((e) => {
      if (!e.added || seen.has(e.id)) return;
      ids.add(e.id);
      genres.set(e.genre, (genres.get(e.genre) || 0) + 1);
    });
  }
  newCache = { key, ids, genres };
  return newCache;
}
app.isNew = (id) => newInfo().ids.has(id);
app.newIds = () => newInfo().ids;
app.newGenres = () => newInfo().genres;
app.newMark = (on) => (on ? '<span class="new-mark" title="新着（まだ開いていない）" aria-label="新着">★</span>' : '');
function markSeen(ids) {
  const add = ids.filter((id) => app.isNew(id));
  if (!add.length) return false;
  app.prefs.seenNew = app.prefs.seenNew.concat(add);
  savePrefs(app.prefs);
  return true;
}
app.markAllSeen = () => {
  if (markSeen([...app.newIds()])) {
    renderGenres();
    render();
  }
};

app.relations = (id) => {
  if (!app.model) return [];
  const key = id + '|' + app.state.rel + '|' + app.model.edges.length;
  if (app.relCache.has(key)) return app.relCache.get(key);
  let rels = relationsOf(id, app.model.adj);
  if (app.state.rel === 'explicit') {
    rels = rels.filter((r) => r.explicit).map((r) => Object.assign({}, r, { items: r.items.filter((x) => !x.edge.inferred) }));
  }
  app.relCache.set(key, rels);
  return rels;
};

// 絞り込み（Library と Galaxy で共通）
app.filtered = (s) => {
  const st = s || app.state;
  if (!app.model) return [];
  let list = app.model.index.entries;
  let reasons = null;
  if (st.q) {
    const hits = searchEntries(list, st.q, { bodies: app.bodies });
    reasons = new Map(hits.map((h) => [h.entry.id, h.reasons]));
    list = hits.map((h) => h.entry);
  }
  const set = (a) => (a.length ? new Set(a) : null);
  const g = set(st.genre), t = set(st.type), m = set(st.mat), v = set(st.ver);
  const tags = st.tag.map(normText);
  const fav = st.fav ? new Set(app.prefs.favorites) : null;
  list = list.filter((e) =>
    (!g || g.has(e.genre)) && (!t || e.types.some((x) => t.has(x))) && (!m || m.has(e.maturity)) && (!v || v.has(e.verified)) &&
    (!tags.length || tags.every((x) => e.tags.indexOf(x) >= 0)) && (!fav || fav.has(e.id)));
  list.reasons = reasons;
  return list;
};

app.hasFilters = () => hasFilters(app.state);
app.clearFilters = () => go(clearFilters(app.state));
app.genre = genreInfo;
app.isMobile = MOBILE;
app.toast = toast;
const search = mountSearch(app);
app.openSearch = () => search.focus();

app.applyAppearance = () => {
  const p = app.prefs;
  document.documentElement.style.setProperty('--ui-glow', String(p.uiGlow));
  if (app.view && app.view.appearance) app.view.appearance();
};
app.setPreset = (name) => {
  Object.assign(app.prefs, PRESETS[name], { preset: name });
  if (name !== 'lowPower' && app.prefs.quality === 'low') app.prefs.quality = 'auto';
  savePrefs(app.prefs);
  app.applyAppearance();
};
app.savePrefs = () => savePrefs(app.prefs);
app.inspMax = () => shell.classList.contains('insp-max');
app.setInspMax = (on) => {
  shell.classList.toggle('insp-max', Boolean(on));
  renderInsp();
};

// ---------- データの読み込み ----------
let loadGen = 0;
async function loadData() {
  if (!isConfigured()) return;
  const gen = ++loadGen;
  const stale = () => gen !== loadGen;
  const s = getSettings();
  app.loading = { phase: 'index', done: 0, total: 0, error: null };
  renderStatus();
  const sourceKey = s.source === 'local' ? 'local' : `gh:${s.owner}/${s.repo}@${s.branch}`;
  // 本文の図解（visual/）の一覧。無ければ自動整形だけになる
  app.visual = createVisualStore(backend(s));
  app.visual.load().then(() => {
    if (!stale() && app.state.sel) renderInsp();
  });
  try {
    const full = await loadKnowledge({
      backend: backend(s),
      kbPath: s.kbPath,
      sourceKey,
      onBase: (m) => {
        if (stale()) return;
        setModel(m);
        app.loading.phase = 'body';
        renderStatus();
      },
      onProgress: (done, total) => {
        if (stale()) return;
        app.loading.done = done;
        app.loading.total = total;
        renderStatus();
        if (app.view && app.view.progress) app.view.progress(done, total);
      },
    });
    if (stale()) return;
    app.bodies = new Map();
    full.sections.forEach((sec, id) => app.bodies.set(id, normText(sec.markdown)));
    setModel(full);
    app.loading.phase = 'done';
    // サイドバーの「受け箱」に未処理の件数（失敗しても表示は続ける）
    refreshInboxCount().then(updateInboxBadge).catch(() => {});
    if (full.failedFiles.length) toast(`${full.failedFiles.length} 個のファイルを読めませんでした（関係が一部欠けています）`, 'warn');
    if (full.fromCache) toast('データを取得できないため、前回保存した索引を表示しています', 'warn');
  } catch (e) {
    if (stale()) return;
    app.loading = { phase: 'error', done: 0, total: 0, error: e.message };
    if (!app.model) render();
  }
  renderStatus();
}

function setModel(m) {
  const prev = app.model;
  app.model = m;
  app.relCache.clear();
  app.stats = stats(m.index.entries);
  // 選択中の ID がデータから消えたら知らせて解除
  if (app.state.sel && !m.index.byId.has(app.state.sel)) {
    toast(`項目「${app.state.sel}」が見つかりません。選択を解除しました`, 'warn');
    renderGenres();
    go({ sel: '' }, { replace: true });
    return;
  }
  renderGenres();
  if (!prev || (app.view && app.view.name !== 'galaxy') || !app.view) render();
  else if (app.view.dataChanged) {
    app.view.dataChanged();
    renderInsp();
  }
}

// ---------- 描画 ----------
function renderStatus() {
  const el = $('#status');
  const m = app.model;
  const L = app.loading;
  const s = getSettings();
  let dot = 'ok';
  let text = '';
  if (L.phase === 'error') {
    dot = 'err';
    text = '取得エラー';
  } else if (L.phase === 'index') text = '索引を読み込み中…';
  else if (L.phase === 'body') text = `本文を解析中 ${L.done}/${L.total || '…'}`;
  else if (m) text = m.fromCache ? '保存済みの索引' : s.source === 'local' ? 'ローカルデータ' : 'GitHub データ';
  if (m && m.fromCache) dot = 'warn';
  el.innerHTML = `
    ${m ? `<span class="stat"><b>${m.index.entries.length}</b><small>ナレッジ</small></span>
` : ''}
    <span title="${esc(m ? `索引の生成: ${m.index.generatedAt}` : '')}"><span class="dot ${dot === 'ok' ? '' : dot}"></span>${esc(text)}</span>`;
}

function renderGenres() {
  const ul = $('#genreList');
  if (!app.model) {
    ul.innerHTML = '';
    return;
  }
  const counts = app.stats.genres;
  const sel = new Set(app.state.genre);
  const known = GENRES.filter((g) => counts.has(g.id));
  const unknown = [...counts.keys()].filter((g) => !GENRES.some((x) => x.id === g)).map((g) => genreInfo(g));
  $('#genreCount').textContent = String(counts.size);
  const fresh = app.newGenres();
  ul.innerHTML = known.concat(unknown).map((g) => `<li><button type="button" data-genre="${esc(g.id)}" aria-pressed="${sel.has(g.id)}" title="${esc(g.name)}で絞り込み${fresh.get(g.id) ? `（新着 ${fresh.get(g.id)} 件）` : ''}">
      <span class="gdot${g.doc ? ' sq' : ''}" style="--g:${g.ui}"></span><span>${app.newMark(fresh.has(g.id))}${esc(g.short)}</span><span class="cnt">${counts.get(g.id)}</span></button></li>`).join('');
  // 発見ページへのリンクに新着の件数
  const n = app.newIds().size;
  $$('[data-view="discover"]').forEach((a) => {
    let b = a.querySelector('.nav-new');
    if (!n) return b && b.remove();
    if (!b) {
      b = document.createElement('span');
      b.className = 'nav-new';
      (a.querySelector('.nv > span') || a.querySelector('span')).appendChild(b);
    }
    b.textContent = `★${n}`;
    b.title = `新着 ${n} 件（発見 → 新着）`;
  });
}

function renderNav() {
  const s = app.state;
  const legacyView = s.view === 'legacy' ? (s.legacy.view === 'note' ? 'notes' : s.legacy.view) : '';
  $$('[data-view]').forEach((a) => {
    const v = a.dataset.view;
    const active = v === s.view || v === legacyView;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    if (['galaxy', 'library', 'discover', 'workflows', 'analytics', 'timeline'].indexOf(v) >= 0) {
      // 選択と絞り込みを引き継いだリンクにする
      a.setAttribute('href', toHash(Object.assign({}, s, { view: v, page: 1 })));
    }
  });
  $$('#genreList button').forEach((b) => b.setAttribute('aria-pressed', String(s.genre.indexOf(b.dataset.genre) >= 0)));
}

function renderInsp() {
  const s = app.state;
  const showsInsp = ['galaxy', 'library', 'discover', 'timeline'].indexOf(s.view) >= 0;
  const want = showsInsp && app.model && (s.sel ? app.prefs.inspector || MOBILE() : !NARROW() && app.prefs.inspector);
  shell.classList.toggle('no-insp', !want);
  if (!want) {
    inspEl.innerHTML = '';
    shell.classList.remove('insp-max');
    return;
  }
  renderInspector(inspEl, app);
}

function renderGate() {
  const local = ['localhost', '127.0.0.1'].indexOf(location.hostname) >= 0;
  viewEl.innerHTML = `<div class="page"><div class="empty-state">
    <h2>はじめに</h2>
    <p>データリポジトリとアクセストークンを登録してください。${local ? '<br>この PC では dev-server 経由で隣のフォルダ（knowledge_lake_data）を読めます。' : ''}</p>
    <p><a class="btn primary" href="#/settings">設定を開く</a> <a class="btn" href="#/help">使い方</a></p>
  </div></div>`;
}

function renderLoadError() {
  viewEl.innerHTML = `<div class="page"><div class="empty-state">
    <h2>ナレッジを読み込めませんでした</h2>
    <p class="notice err" style="display:inline-block;text-align:left">${esc(app.loading.error)}</p>
    <p><button class="btn primary" id="retry" type="button">再試行</button> <a class="btn" href="#/settings">設定を確認</a></p>
  </div></div>`;
  $('#retry', viewEl).addEventListener('click', () => {
    viewEl.innerHTML = '<div class="loading-bar"></div>';
    loadData();
  });
}

let legacySynced = false;
function renderLegacy(l) {
  viewEl.className = 'view';
  viewEl.innerHTML = '<div class="legacy" id="legacyRoot"></div>';
  const root = $('#legacyRoot');
  if (!isConfigured() && l.view !== 'settings' && l.view !== 'help') return renderGate();
  if (l.view === 'note') renderDetail(root, l.arg);
  else if (l.view === 'add') renderAdd(root);
  else if (l.view === 'inbox') renderInbox(root, app);
  else if (l.view === 'settings') renderSettings(root, app);
  else if (l.view === 'help') renderHelp(root);
  else renderList(root);
  root.addEventListener('kl:reload', () => syncNotes());
  if ((l.view === 'notes' || l.view === 'note') && !legacySynced) {
    legacySynced = true;
    syncNotes(true);
  }
}

async function syncNotes(quiet) {
  if (!isConfigured()) return;
  const before = notesData.index ? notesData.index.generatedAt : null;
  try {
    await refresh();
    refreshInboxCount()
      .then((n) => {
        const pill = $('#inboxPill');
        if (pill) {
          pill.textContent = `受け箱 ${n} 件（未処理）`;
          pill.hidden = !n;
        }
        updateInboxBadge(n);
      })
      .catch(() => {});
    if (!quiet) toast('最新の状態にしました', 'ok');
  } catch (e) {
    notesData.error = e.message;
    toast(notesData.index ? `更新できませんでした（保存済みの内容を表示中）: ${e.message}` : e.message, 'error');
  }
  const after = notesData.index ? notesData.index.generatedAt : null;
  if (before !== after && app.state.view === 'legacy') render();
}

const MOUNTS = { galaxy: mountGalaxy, library: mountLibrary, discover: mountLibrary, analytics: mountAnalytics, timeline: mountTimeline, workflows: mountWorkflows };

export function render() {
  const s = parseHash(location.hash);
  if (s.view === '') {
    history.replaceState(null, '', toHash(Object.assign(emptyState(), { view: MOBILE() ? 'library' : 'galaxy' })));
    return render();
  }
  // 無効な ID は案内して外す
  if (s.sel && app.model && !app.model.index.byId.has(s.sel)) {
    toast(`項目「${s.sel}」は見つかりません（削除・改名された可能性があります）`, 'warn');
    s.sel = '';
    history.replaceState(null, '', toHash(s));
  }
  const prev = app.state;
  app.state = s;
  // 新着の項目を開いたら既読にする（URL から直接開いた場合も含む）
  if (s.sel && app.model && markSeen([s.sel])) renderGenres();
  shell.dataset.view = s.view;
  if (prev.sel !== s.sel) inspAside.classList.remove('expanded');
  search.sync();
  renderNav();
  shell.classList.toggle('side-open', false);
  $('#sideToggle').setAttribute('aria-expanded', String(!shell.classList.contains('no-side')));

  if (s.view === 'legacy') {
    disposeView();
    shell.classList.add('no-insp');
    return renderLegacy(s.legacy);
  }
  if (!isConfigured()) {
    disposeView();
    shell.classList.add('no-insp');
    return renderGate();
  }
  if (!app.model) {
    disposeView();
    shell.classList.add('no-insp');
    if (app.loading.phase === 'error') return renderLoadError();
    viewEl.className = 'view';
    viewEl.innerHTML = '<div class="loading-bar"></div><div class="page"><p class="muted">ナレッジを読み込んでいます…</p></div>';
    return;
  }
  const name = s.view;
  if (!app.view || app.view.name !== name || (name !== prev.view)) {
    disposeView();
    viewEl.className = 'view' + (name === 'galaxy' ? ' full' : '');
    viewEl.innerHTML = '';
    app.view = MOUNTS[name](viewEl, app, name);
  } else app.view.update(prev);
  renderInsp();
}
app.render = render;
app.renderInspector = renderInsp;

function disposeView() {
  if (app.view && app.view.dispose) app.view.dispose();
  app.view = null;
}

// ---------- グローバル操作 ----------
$('#genreList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-genre]');
  if (!b) return;
  const g = b.dataset.genre;
  const cur = app.state.genre;
  const next = cur.indexOf(g) >= 0 ? cur.filter((x) => x !== g) : cur.concat(g);
  const view = ['galaxy', 'library', 'analytics'].indexOf(app.state.view) >= 0 ? app.state.view : 'library';
  go({ genre: next, page: 1, view });
});
$('#searchBtnMobile').addEventListener('click', () => app.openSearch());
$('#sideToggle').addEventListener('click', () => {
  if (NARROW()) shell.classList.toggle('side-open');
  else {
    shell.classList.toggle('no-side');
    app.prefs.sidebar = !shell.classList.contains('no-side');
    savePrefs(app.prefs);
  }
});
$('#moreBtn').addEventListener('click', () => shell.classList.toggle('side-open'));
document.addEventListener('click', (e) => {
  if (shell.classList.contains('side-open') && !e.target.closest('#side') && !e.target.closest('#moreBtn') && !e.target.closest('#sideToggle')) {
    shell.classList.remove('side-open');
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    app.openSearch();
    return;
  }
  if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]') && !document.querySelector('.dlg-backdrop')) {
    e.preventDefault();
    app.openSearch();
    return;
  }
  if (e.key === 'Escape' && !document.querySelector('.dlg-backdrop') && !e.isComposing) {
    if (shell.classList.contains('side-open')) return shell.classList.remove('side-open');
    if (app.inspMax()) return app.setInspMax(false);
    if (app.view && app.view.escape && app.view.escape()) return;
    if (app.state.sel && ['galaxy', 'library', 'discover', 'timeline'].indexOf(app.state.view) >= 0 && !e.target.closest('input, select, textarea')) {
      app.select('');
    }
  }
});
window.addEventListener('hashchange', render);
window.addEventListener('popstate', render);
window.addEventListener('online', async () => {
  const n = await flushQueue().catch(() => 0);
  if (n) toast(`保留していた ${n} 件を受け箱に送りました`, 'ok');
});
document.addEventListener('kl:settings', () => {
  app.model = null;
  app.bodies = null;
  legacySynced = false;
  render();
  loadData();
});
let lastMobile = MOBILE();
window.addEventListener('resize', () => {
  const m = MOBILE();
  if (m !== lastMobile) {
    lastMobile = m;
    renderInsp();
  }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
if (!app.prefs.sidebar) shell.classList.add('no-side');

// ---------- 詳細パネルの幅（境界をドラッグ・左右キー・ダブルクリックで既定） ----------
const INSP_DEFAULT = 352;
function inspLimits() {
  const side = shell.classList.contains('no-side') || NARROW() ? 0 : 232;
  return [300, Math.max(320, Math.min(960, innerWidth - side - 380))];
}
function setInspW(w, save) {
  const [lo, hi] = inspLimits();
  const v = Math.round(Math.min(hi, Math.max(lo, w)));
  shell.style.setProperty('--insp-w', v + 'px');
  const rz = $('#inspResizer');
  rz.setAttribute('aria-valuenow', String(v));
  rz.setAttribute('aria-valuemin', String(lo));
  rz.setAttribute('aria-valuemax', String(hi));
  if (save) {
    app.prefs.inspW = v;
    savePrefs(app.prefs);
  }
}
if (app.prefs.inspW) setInspW(app.prefs.inspW);
(function () {
  const rz = $('#inspResizer');
  let drag = null;
  rz.addEventListener('pointerdown', (e) => {
    if (MOBILE() || app.inspMax()) return;
    e.preventDefault();
    rz.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, w: inspAside.getBoundingClientRect().width };
    shell.classList.add('resizing');
  });
  rz.addEventListener('pointermove', (e) => {
    if (drag) setInspW(drag.w + (drag.x - e.clientX));
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    shell.classList.remove('resizing');
    setInspW(inspAside.getBoundingClientRect().width, true);
  };
  rz.addEventListener('pointerup', end);
  rz.addEventListener('pointercancel', end);
  rz.addEventListener('dblclick', () => {
    shell.style.removeProperty('--insp-w');
    app.prefs.inspW = 0;
    savePrefs(app.prefs);
  });
  rz.addEventListener('keydown', (e) => {
    const cur = inspAside.getBoundingClientRect().width;
    if (e.key === 'ArrowLeft') setInspW(cur + 32, true);
    else if (e.key === 'ArrowRight') setInspW(cur - 32, true);
    else return;
    e.preventDefault();
  });
})();
const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
app.reducedMotion = mq.matches;
mq.addEventListener('change', () => {
  app.reducedMotion = mq.matches;
  app.applyAppearance();
});

// テスト・開発用（localhost のときだけ）
if (['localhost', '127.0.0.1'].indexOf(location.hostname) >= 0) window.__kl = app;

takeShareParams();
loadCached();
app.applyAppearance();
render();
loadData();
flushQueue().catch(() => 0);
