// Library（一覧）と Discover（条件プリセット）。表は PC、カードはモバイル。
import { esc } from '../util.js';
import { MATURITY_ORDER, VERIFIED_ORDER } from '../kb/genres.js';
import { filterChips, handleChipClick } from './filters.js';

const PAGE = 50;
const COLS = [
  ['title', '名称'],
  ['type', '種別', false],
  ['genre', '分類'],
  ['tags', '主要タグ', false],
  ['score', '実用性'],
  ['maturity', '成熟度'],
  ['verified', '検証'],
  ['updated', '更新日'],
];

export const PRESET_DEFS = {
  new: { label: '★ 新着', desc: 'ナレッジベースに新しく加わった項目（新しい順、最大 100 件）。★ はこの端末でまだ開いていない項目で、開くと消えます。', fresh: true },
  top: { label: '評価上位', desc: '実用性 5 かつ「文献確認」の項目。実用性 → 有用性の順。', fn: (e) => e.scores[0] === 5 && e.verified === '文献確認', sort: (a, b) => (b.scores[1] || 0) - (a.scores[1] || 0) },
  future: { label: '将来性・独自性', desc: '将来性 5 かつ独自性 4 以上。', fn: (e) => e.scores[4] === 5 && (e.scores[5] || 0) >= 4 },
  hubs: { label: '関係の多い項目', desc: '明示リンクと推定関係の相手が多い順（上位 40 件）。', hubs: true },
  isolated: { label: '関係なし', desc: '明示リンクも共通タグの推定関係もない項目。タグ付けや本文リンクの見直し候補。', isolated: true },
  unverified: { label: '未確認', desc: '検証状況が「未確認」の項目。裏付けが弱いので扱いに注意。', fn: (e) => e.verified === '未確認' },
  deprecated: { label: '開発停止・非推奨', desc: '成熟度が「開発停止・非推奨」。代替を確認する。', fn: (e) => e.maturity === '開発停止・非推奨' },
  favorites: { label: 'お気に入り', desc: 'この端末で ★ を付けた項目。', fav: true },
  recent: { label: '最近見た', desc: 'この端末で最近選択した項目（新しい順）。', recent: true },
};

function sortList(list, sort, dir, app) {
  const k = dir === 'asc' ? 1 : -1;
  const str = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const by = {
    title: (a, b) => str(a.title.toLowerCase(), b.title.toLowerCase()),
    type: (a, b) => str(a.type, b.type),
    genre: (a, b) => str(app.genre(a.genre).short, app.genre(b.genre).short),
    score: (a, b) => (a.scores[0] || 0) - (b.scores[0] || 0) || (a.scores[1] || 0) - (b.scores[1] || 0),
    maturity: (a, b) => MATURITY_ORDER.indexOf(b.maturity) - MATURITY_ORDER.indexOf(a.maturity),
    verified: (a, b) => VERIFIED_ORDER.indexOf(b.verified) - VERIFIED_ORDER.indexOf(a.verified),
    updated: (a, b) => str(a.updated, b.updated),
  }[sort] || (() => 0);
  return list.slice().sort((a, b) => by(a, b) * k || str(a.title, b.title));
}

function scoreCell(v) {
  return `<span class="score" title="実用性 ${v == null ? '—' : v} / 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${v != null && i <= v ? 'on' : ''}"></i>`).join('')} ${v == null ? '—' : v}</span>`;
}

export function mountLibrary(root, app, name) {
  const isDiscover = name === 'discover';
  const st = app.stats;
  const opts = (arr, cur) => arr.map(([k, n]) => `<option value="${esc(k)}" ${cur.indexOf(k) >= 0 ? 'selected' : ''}>${esc(k)}（${n}）</option>`).join('');
  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div><div class="crumb">${isDiscover ? 'DISCOVER' : 'LIBRARY'}</div><h1>${isDiscover ? '発見' : 'ナレッジ一覧'}</h1>
        <p>${isDiscover ? '決まった条件で注目したい項目を集めます（おすすめの推測はしません）。' : `全 ${app.model.index.entries.length} 件。上の検索欄・左の分類・下の条件で絞り込み、行を押すと詳細が出ます。`}</p></div>
    </div>
    ${isDiscover ? `<div class="preset-list" role="group" aria-label="条件プリセット">${Object.keys(PRESET_DEFS).map((k) => `<button class="btn sm" type="button" data-preset="${k}">${esc(PRESET_DEFS[k].label)}</button>`).join('')}</div><p class="preset-desc" id="presetDesc"></p>` : `
    <div class="filters">
      <select class="field" id="fType" aria-label="種別"><option value="">種別：すべて</option>${opts(st.types, app.state.type)}</select>
      <select class="field" id="fMat" aria-label="成熟度"><option value="">成熟度：すべて</option>${opts(st.maturity, app.state.mat)}</select>
      <select class="field" id="fVer" aria-label="検証状況"><option value="">検証：すべて</option>${opts(st.verified, app.state.ver)}</select>
      <button class="btn sm" type="button" id="fFav" aria-pressed="false">★ お気に入りのみ</button>
      <select class="field" id="fSort" aria-label="並び順">${COLS.filter((c) => c[2] !== false).map(([k, l]) => `<option value="${k}">並び順：${l}</option>`).join('')}</select>
    </div>
    <div class="active-filters" id="active"></div>`}
    <div class="result-line" id="resLine" role="status" aria-live="polite"></div>
    <div class="table-wrap"><table class="lib" id="libTable"><thead><tr>
      <th scope="col"><span class="sr-only">お気に入り</span>★</th>
      ${COLS.map(([k, l, sortable]) => `<th scope="col" data-col="${k}" class="col-${k}">${sortable === false || isDiscover ? esc(l) : `<button type="button" data-sort="${k}">${esc(l)}<span class="arrow" aria-hidden="true"></span></button>`}</th>`).join('')}
    </tr></thead><tbody id="libBody"></tbody></table></div>
    <ul class="lib-cards" id="libCards"></ul>
    <nav class="pager" id="pager" aria-label="ページ"></nav>
  </div>`;
  const $ = (s) => root.querySelector(s);
  let current = [];
  // 指定が無ければ、まだ開いていない新着があるときは「新着」、無ければ「評価上位」
  const defaultPreset = app.newIds().size ? 'new' : 'top'; // 開いた時点で決める（閲覧中に既読になっても切り替わらない）
  const presetKey = (s) => (Object.prototype.hasOwnProperty.call(PRESET_DEFS, s.preset) ? s.preset : defaultPreset);

  function compute(s) {
    if (!isDiscover) return sortList(app.filtered(s), s.sort, s.dir, app);
    const p = PRESET_DEFS[presetKey(s)];
    const all = app.model.index.entries;
    if (p.hubs) return all.slice().sort((a, b) => (app.model.degree.get(b.id) || 0) - (app.model.degree.get(a.id) || 0)).slice(0, 40);
    if (p.isolated) return all.filter((e) => !app.model.degree.get(e.id));
    if (p.fav) return app.prefs.favorites.map((id) => app.entry(id)).filter(Boolean);
    if (p.recent) return app.prefs.recent.map((id) => app.entry(id)).filter(Boolean);
    if (p.fresh) {
      // 開いても並びが変わらないよう、未読かどうかでは並べ替えない
      return all.filter((e) => e.added).sort((a, b) => (a.added < b.added ? 1 : a.added > b.added ? -1 : 0) || (b.scores[0] || 0) - (a.scores[0] || 0) || (a.title < b.title ? -1 : 1)).slice(0, 100);
    }
    const list = all.filter(p.fn);
    return p.sort ? list.sort(p.sort) : sortList(list, 'score', 'desc', app);
  }

  function rowsHtml(list, s) {
    return list.map((e, i) => {
      const g = app.genre(e.genre);
      const sel = e.id === s.sel;
      const why = current.reasons && current.reasons.get(e.id);
      return `<tr class="row" data-id="${esc(e.id)}" aria-selected="${sel}" tabindex="${sel || (!s.sel && i === 0) ? 0 : -1}">
        <td><button class="fav" type="button" data-fav="${esc(e.id)}" aria-pressed="${app.isFavorite(e.id)}" aria-label="お気に入り">${app.isFavorite(e.id) ? '★' : '☆'}</button></td>
        <td><div class="cell-title"><b>${app.newMark(app.isNew(e.id))}${esc(e.title)}</b><span class="desc" title="${esc(e.oneLine)}">${esc(e.oneLine)}</span>${why ? `<span class="small" style="color:var(--faint)">一致：${esc(why.join('・'))}</span>` : ''}<span class="cell-sub"><span class="chip">${esc(e.types[0] || '—')}</span><span class="mat mat-${esc(e.maturity)}">${esc(e.maturity)}</span></span></div></td>
        <td class="col-type"><span class="chip">${esc(e.types[0] || '—')}</span></td>
        <td><span class="cell-genre"><span class="gdot${g.doc ? ' sq' : ''}" style="--g:${g.ui}"></span>${esc(g.short)}</span></td>
        <td class="col-tags"><div class="cell-tags">${e.tags.slice(0, 3).map((t) => `<button type="button" class="tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div></td>
        <td>${scoreCell(e.scores[0])}</td>
        <td class="col-mat"><span class="mat mat-${esc(e.maturity)}">${esc(e.maturity)}</span></td>
        <td><span class="ver ver-${esc(e.verified)}">${esc(e.verified)}</span></td>
        <td class="mono small nowrap">${esc(e.updated)}</td>
      </tr>`;
    }).join('');
  }
  function cardsHtml(list, s) {
    return list.map((e) => `<li><button type="button" data-id="${esc(e.id)}" aria-selected="${e.id === s.sel}">
      <span class="t">${app.newMark(app.isNew(e.id))}${esc(e.title)}</span><span class="s">${esc(e.oneLine)}</span>
      <span class="m"><span class="cell-genre"><span class="gdot" style="--g:${app.genre(e.genre).ui}"></span>${esc(app.genre(e.genre).short)}</span><span class="ver ver-${esc(e.verified)}">${esc(e.verified)}</span><span>実用性 ${e.scores[0] == null ? '—' : e.scores[0]}/5</span></span>
    </button></li>`).join('');
  }

  function update() {
    const s = app.state;
    current = compute(s);
    const total = current.length;
    const pages = Math.max(1, Math.ceil(total / PAGE));
    const page = Math.min(Math.max(1, s.page), pages);
    const slice = isDiscover ? current : current.slice((page - 1) * PAGE, page * PAGE);
    if (!isDiscover) {
      $('#fType').value = s.type[0] || '';
      $('#fMat').value = s.mat[0] || '';
      $('#fVer').value = s.ver[0] || '';
      $('#fFav').setAttribute('aria-pressed', String(s.fav));
      $('#fSort').value = s.sort;
      $('#active').innerHTML = filterChips(app);
      root.querySelectorAll('th[data-col]').forEach((th) => {
        const on = th.dataset.col === s.sort;
        if (on) th.setAttribute('aria-sort', s.dir === 'asc' ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
        const ar = th.querySelector('.arrow');
        if (ar) ar.textContent = on ? (s.dir === 'asc' ? '▲' : '▼') : '';
      });
    } else {
      const key = presetKey(s);
      root.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === key)));
      const n = app.newIds().size;
      const nb = root.querySelector('[data-preset="new"]');
      if (nb) nb.textContent = n ? `★ 新着 ${n}` : '★ 新着';
      $('#presetDesc').innerHTML = `条件：${esc(PRESET_DEFS[key].desc)}${key === 'new' && n ? ' <button class="btn sm ghost" type="button" data-act="seen-all">すべて既読にする</button>' : ''}`;
    }
    const all = app.model.index.entries.length;
    $('#resLine').innerHTML = total
      ? `<span>${isDiscover ? `${total} 件` : `全 ${all} 件中 <b>${total}</b> 件${total > PAGE ? `（${(page - 1) * PAGE + 1}–${Math.min(page * PAGE, total)} 件を表示）` : ''}`}</span>${s.sel ? '<span class="muted">↑↓ で移動、Enter で詳細</span>' : ''}`
      : '';
    if (!total) {
      $('#libBody').innerHTML = '';
      $('#libCards').innerHTML = '';
      $('#pager').innerHTML = '';
      $('#resLine').innerHTML = `<div class="empty-state" style="width:100%"><h2>該当する項目がありません</h2><p>${isDiscover ? (presetKey(app.state) === 'new' ? 'まだ新しく加わった項目はありません。' : 'この条件に合う項目はまだありません。') : '条件を減らすか、別のキーワード（英語名・タグ名など）で試してください。'}</p>${!isDiscover && app.hasFilters() ? '<button class="btn primary" type="button" data-act="clear">条件をすべて解除</button>' : ''}</div>`;
      return;
    }
    $('#libBody').innerHTML = rowsHtml(slice, s);
    $('#libCards').innerHTML = cardsHtml(slice, s);
    $('#pager').innerHTML = isDiscover || pages <= 1 ? '' : pagerHtml(page, pages);
  }

  function pagerHtml(page, pages) {
    const nums = [];
    for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 2) nums.push(i);
    let out = `<button type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="前のページ">‹</button>`;
    let last = 0;
    nums.forEach((n) => {
      if (n - last > 1) out += '<span class="muted">…</span>';
      out += `<button type="button" data-page="${n}" ${n === page ? 'aria-current="page"' : ''}>${n}</button>`;
      last = n;
    });
    return out + `<button type="button" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="次のページ">›</button>`;
  }

  // ---- 入力 ----
  if (!isDiscover) {
    const sel1 = (id, key) => $(id).addEventListener('change', (e) => app.go({ [key]: e.target.value ? [e.target.value] : [], page: 1 }));
    sel1('#fType', 'type');
    sel1('#fMat', 'mat');
    sel1('#fVer', 'ver');
    $('#fSort').addEventListener('change', (e) => app.go({ sort: e.target.value, dir: e.target.value === 'title' || e.target.value === 'genre' ? 'asc' : 'desc' }, { replace: true }));
    $('#fFav').addEventListener('click', () => app.go({ fav: !app.state.fav, page: 1 }));
  }

  root.addEventListener('click', (e) => {
    const t = e.target;
    const fav = t.closest('[data-fav]');
    if (fav) {
      e.stopPropagation();
      app.toggleFavorite(fav.dataset.fav);
      return;
    }
    const tag = t.closest('[data-tag]');
    if (tag) {
      e.stopPropagation();
      const cur = app.state.tag;
      if (cur.indexOf(tag.dataset.tag) < 0) app.go({ view: 'library', tag: cur.concat(tag.dataset.tag), page: 1 });
      return;
    }
    const srt = t.closest('[data-sort]');
    if (srt) {
      const k = srt.dataset.sort;
      const s = app.state;
      app.go({ sort: k, dir: s.sort === k ? (s.dir === 'asc' ? 'desc' : 'asc') : k === 'title' || k === 'genre' ? 'asc' : 'desc' }, { replace: true });
      return;
    }
    if (t.closest('[data-act="seen-all"]')) return app.markAllSeen();
    if (handleChipClick(e, app)) return;
    const pg = t.closest('[data-page]');
    if (pg && !pg.disabled) {
      app.go({ page: Number(pg.dataset.page) });
      root.closest('.view').scrollTop = 0;
      return;
    }
    const pr = t.closest('[data-preset]');
    if (pr) return app.go({ preset: pr.dataset.preset }, { replace: true });
    const row = t.closest('[data-id]');
    if (row) app.select(row.dataset.id);
  });
  root.addEventListener('keydown', (e) => {
    const row = e.target.closest && e.target.closest('tr.row');
    if (!row) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
      if (next) {
        next.focus();
        row.tabIndex = -1;
        next.tabIndex = 0;
      } else if (e.key === 'ArrowUp' && !isDiscover) document.getElementById('q').focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      app.prefs.inspector = true;
      app.select(row.dataset.id);
      requestAnimationFrame(() => {
        const r2 = root.querySelector(`tr.row[data-id="${CSS.escape(row.dataset.id)}"]`);
        if (r2) r2.focus();
      });
    }
  });

  update();
  return { name, update, dataChanged: update, dispose() {} };
}
