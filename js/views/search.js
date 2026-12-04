// 上部の検索欄（アプリ内で検索欄はここ 1 つだけ）。
// - 入力すると候補を出し、同時に今の画面（グラフ・一覧・分析）をその語で絞り込む（URL の q）。
// - ↑↓ で候補を選び Enter で開く。候補を選ばずに Enter なら絞り込みだけ確定して候補を閉じる。
// - Esc：候補を閉じる → もう一度で語を消す。Ctrl/Cmd+K と / で入力欄へ移動。
// - IME の変換確定の Enter では何もしない。
import { esc } from '../util.js';
import { searchEntries } from '../kb/search.js';

const FILTER_VIEWS = ['galaxy', 'library', 'analytics'];

export function mountSearch(app) {
  const box = document.getElementById('qbox');
  const q = document.getElementById('q');
  const pop = document.getElementById('qPop');
  const list = document.getElementById('qList');
  const head = document.getElementById('qHead');
  const clearBtn = document.getElementById('qClear');
  let hits = [];
  let active = -1;
  let composing = false;
  let timer = 0;
  let open = false;

  function hl(text, words) {
    let out = esc(text);
    words.forEach((w) => {
      if (!w) return;
      const re = new RegExp(esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
      out = out.replace(re, (m) => `<mark>${m}</mark>`);
    });
    return out;
  }
  function targetView() {
    return FILTER_VIEWS.indexOf(app.state.view) >= 0 ? app.state.view : 'library';
  }
  const viewName = (v) => ({ galaxy: '知識グラフ', library: '一覧', analytics: '分析' }[v] || '一覧');

  function show(on) {
    open = on;
    pop.hidden = !on;
    q.setAttribute('aria-expanded', String(on));
    box.classList.toggle('open', on);
  }
  function renderList() {
    if (!app.model) return;
    const text = q.value.trim();
    const words = text.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
    let all = [];
    if (text) {
      all = searchEntries(app.model.index.entries, text, { bodies: app.bodies });
      hits = all.slice(0, 8);
    } else {
      hits = app.prefs.recent.map((id) => app.entry(id)).filter(Boolean).slice(0, 6).map((e) => ({ entry: e, reasons: ['最近見た'] }));
    }
    active = -1;
    q.removeAttribute('aria-activedescendant');
    const tv = targetView();
    head.innerHTML = text
      ? `<span><b>${all.length}</b> 件が一致${all.length ? `（${esc(viewName(tv))}を絞り込み中）` : ''}</span>${all.length > hits.length ? `<button class="btn sm ghost" type="button" data-act="all">一覧で全 ${all.length} 件を見る →</button>` : ''}`
      : `<span>${hits.length ? '最近見た項目' : '名前・説明・タグ・本文から探せます（日本語・英語）'}</span>`;
    if (!hits.length) {
      list.innerHTML = text ? `<li class="q-empty" role="presentation"><b>見つかりませんでした。</b><span>英語名・タグ名（例：mcp, remotion）や短い語で試してください。</span></li>` : '';
      return;
    }
    list.innerHTML = hits.map((h, i) => {
      const e = h.entry;
      const g = app.genre(e.genre);
      return `<li role="option" id="qOpt${i}" data-i="${i}" aria-selected="false">
        <span class="gdot" style="--g:${g.ui}"></span><span class="t">${hl(e.title, words)}</span><span class="why">${esc(g.short)}${h.reasons.length ? '・' + esc(h.reasons.slice(0, 2).join('・')) : ''}</span>
        <span class="s">${hl(e.oneLine, words)}</span></li>`;
    }).join('');
  }
  function setActive(i) {
    if (!hits.length) return;
    active = (i + hits.length) % hits.length;
    list.querySelectorAll('[role=option]').forEach((li) => li.setAttribute('aria-selected', String(Number(li.dataset.i) === active)));
    const el = list.querySelector(`#qOpt${active}`);
    if (el) el.scrollIntoView({ block: 'nearest' });
    q.setAttribute('aria-activedescendant', `qOpt${active}`);
  }
  function apply(now) {
    clearTimeout(timer);
    const run = () => {
      const v = q.value.trim();
      clearBtn.hidden = !q.value;
      if (v === app.state.q && FILTER_VIEWS.indexOf(app.state.view) >= 0) return;
      if (!v && !app.state.q) return;
      app.go({ q: v, page: 1, view: v ? targetView() : app.state.view }, { replace: true });
    };
    if (now) run();
    else timer = setTimeout(run, 160);
  }
  function choose(i) {
    const h = hits[i];
    if (!h) return;
    show(false);
    const view = ['galaxy', 'library', 'discover', 'timeline', 'workflows'].indexOf(app.state.view) >= 0 ? app.state.view : 'library';
    app.prefs.inspector = true;
    app.select(h.entry.id, { view });
    q.blur();
  }

  q.addEventListener('focus', () => {
    renderList();
    show(true);
  });
  q.addEventListener('compositionstart', () => (composing = true));
  q.addEventListener('compositionend', () => {
    composing = false;
    renderList();
    apply();
  });
  q.addEventListener('input', () => {
    clearBtn.hidden = !q.value;
    if (composing) return;
    renderList();
    show(true);
    apply();
  });
  q.addEventListener('keydown', (e) => {
    if (e.isComposing || composing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) show(true);
      setActive(active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(active - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) return choose(active);
      apply(true);
      show(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (open) show(false);
      else if (q.value) {
        q.value = '';
        apply(true);
      } else q.blur();
    }
  });
  clearBtn.addEventListener('click', () => {
    q.value = '';
    apply(true);
    renderList();
    q.focus();
  });
  pop.addEventListener('mousedown', (e) => e.preventDefault()); // クリックで入力のフォーカスを失わない
  pop.addEventListener('click', (e) => {
    const li = e.target.closest('[role=option]');
    if (li) return choose(Number(li.dataset.i));
    if (e.target.closest('[data-act="all"]')) {
      show(false);
      app.go({ view: 'library', q: q.value.trim(), page: 1 });
    }
  });
  list.addEventListener('mousemove', (e) => {
    const li = e.target.closest('[role=option]');
    if (li && Number(li.dataset.i) !== active) setActive(Number(li.dataset.i));
  });
  document.addEventListener('pointerdown', (e) => {
    if (open && !box.contains(e.target)) show(false);
  });
  q.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement !== q) {
      show(false);
      document.getElementById('shell').classList.remove('search-open');
    }
  }, 120));

  return {
    focus() {
      document.getElementById('shell').classList.add('search-open');
      q.focus();
      q.select();
    },
    // URL の q が外から変わったとき（チップで解除など）に入力欄を合わせる
    sync() {
      if (document.activeElement !== q && q.value !== app.state.q) q.value = app.state.q;
      clearBtn.hidden = !q.value;
    },
  };
}
