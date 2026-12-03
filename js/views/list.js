// 一覧画面：検索・絞り込み・並び替え
import { esc, $, $$, LABELS, fmtDate, fmtAgo } from '../util.js';
import { data } from '../store.js';

const FKEY = 'kl.filters';
const DEFAULT_F = { q: '', genres: [], priorities: [], status: '', unverified: false, sort: 'created' };
const getF = () => {
  try {
    return { ...DEFAULT_F, ...JSON.parse(sessionStorage.getItem(FKEY)) };
  } catch (e) {
    return { ...DEFAULT_F };
  }
};
const setF = (f) => sessionStorage.setItem(FKEY, JSON.stringify(f));

const PRIORITY_ORDER = { S: 0, A: 1, B: 2 };

function matches(n, f, words) {
  if (f.genres.length && !f.genres.includes(n.genre)) return false;
  if (f.priorities.length && !f.priorities.includes(n.priority)) return false;
  if (f.status && n.status !== f.status) return false;
  if (f.unverified && n.verification === 'verified') return false;
  if (words.length) {
    const hay = n._hay || (n._hay = [n.title, n.oneliner, n.author, n.tags.join(' '), n.body].join('\n').toLowerCase());
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

function sorted(list, sort) {
  const by = {
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    priority: (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.createdAt.localeCompare(a.createdAt),
    title: (a, b) => a.title.localeCompare(b.title),
  }[sort];
  return list.slice().sort(by);
}

export function genreChip(g, extra = '') {
  if (!g) return '';
  return `<span class="genre" style="--g:${esc(g.color)}" ${extra}>${esc(g.name)}</span>`;
}

function card(n) {
  const g = data.genreMap.get(n.genre);
  return `<a class="card" href="#/note/${encodeURIComponent(n.id)}">
    <div class="card-head">
      <span class="prio prio-${esc(n.priority)}">${esc(n.priority)}</span>
      <h3>${esc(n.title)}</h3>
    </div>
    <p class="oneliner">${esc(n.oneliner)}</p>
    <div class="meta">
      ${genreChip(g)}
      <span class="status status-${esc(n.status)}">${esc(LABELS.status[n.status] || n.status)}</span>
      ${n.verification !== 'verified' ? `<span class="verif verif-${esc(n.verification)}">${esc(LABELS.verification[n.verification])}</span>` : ''}
      <span class="muted">${esc(LABELS.type[n.type] || n.type)} · ${esc(fmtDate(n.createdAt))}</span>
    </div>
  </a>`;
}

export function renderList(root) {
  if (!data.index) {
    root.innerHTML = `<div class="empty">${esc(data.error || 'データを読み込み中…')}</div>`;
    return;
  }
  const f = getF();
  const genres = data.index.genres || [];
  const notes = data.index.notes;
  const counts = {};
  for (const n of notes) counts[n.genre] = (counts[n.genre] || 0) + 1;

  root.innerHTML = `
    <section class="toolbar">
      <div class="statusline">
        <span>${notes.length} 件</span>
        <span class="pill" id="inboxPill" ${data.inboxCount ? '' : 'hidden'}>受け箱 ${data.inboxCount || 0} 件（未処理）</span>
        <span class="muted">更新 ${esc(fmtAgo(data.fetchedAt))}</span>
        <button class="link" data-act="reload">再読み込み</button>
      </div>
      <input id="q" type="search" placeholder="検索（タイトル・説明・タグ・本文）" value="${esc(f.q)}" autocomplete="off">
      <div class="chips" id="genres">
        ${genres
          .filter((g) => counts[g.id])
          .map((g) => `<button class="chip ${f.genres.includes(g.id) ? 'on' : ''}" data-genre="${esc(g.id)}" style="--g:${esc(g.color)}">${esc(g.name)} <small>${counts[g.id]}</small></button>`)
          .join('')}
      </div>
      <div class="filters">
        <div class="seg" id="prio">
          ${['S', 'A', 'B'].map((p) => `<button class="${f.priorities.includes(p) ? 'on' : ''}" data-prio="${p}">${p}</button>`).join('')}
        </div>
        <select id="status">
          <option value="">状態: すべて</option>
          ${Object.entries(LABELS.status).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <select id="sort">
          ${[['created', '追加が新しい順'], ['updated', '更新が新しい順'], ['priority', '優先度順'], ['title', 'タイトル順']]
            .map(([k, v]) => `<option value="${k}" ${f.sort === k ? 'selected' : ''}>${v}</option>`)
            .join('')}
        </select>
        <label class="check"><input type="checkbox" id="unverified" ${f.unverified ? 'checked' : ''}> 未確認・一部確認のみ</label>
        <button class="link" data-act="clear">条件をクリア</button>
      </div>
    </section>
    <p class="count muted" id="count"></p>
    <section class="cards" id="cards"></section>`;

  const update = () => {
    const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = sorted(notes.filter((n) => matches(n, f, words)), f.sort);
    $('#count', root).textContent = list.length === notes.length ? '' : `${list.length} 件が該当`;
    $('#cards', root).innerHTML = list.length ? list.map(card).join('') : '<div class="empty">該当するノートがありません</div>';
    setF(f);
  };

  $('#q', root).addEventListener('input', (e) => {
    f.q = e.target.value;
    update();
  });
  $('#genres', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-genre]');
    if (!b) return;
    const id = b.dataset.genre;
    f.genres = f.genres.includes(id) ? f.genres.filter((x) => x !== id) : f.genres.concat(id);
    b.classList.toggle('on');
    update();
  });
  $('#prio', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-prio]');
    if (!b) return;
    const p = b.dataset.prio;
    f.priorities = f.priorities.includes(p) ? f.priorities.filter((x) => x !== p) : f.priorities.concat(p);
    b.classList.toggle('on');
    update();
  });
  $('#status', root).addEventListener('change', (e) => {
    f.status = e.target.value;
    update();
  });
  $('#sort', root).addEventListener('change', (e) => {
    f.sort = e.target.value;
    update();
  });
  $('#unverified', root).addEventListener('change', (e) => {
    f.unverified = e.target.checked;
    update();
  });
  $$('[data-act]', root).forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.act === 'clear') {
        setF(DEFAULT_F);
        renderList(root);
      } else {
        root.dispatchEvent(new CustomEvent('kl:reload', { bubbles: true }));
      }
    })
  );
  update();
}
