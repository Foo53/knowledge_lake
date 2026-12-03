// 起動とルーティング（#/ 一覧, #/note/:id 詳細, #/add 追加, #/settings 設定）
import { $, $$, toast } from './util.js';
import { data, loadCached, refresh, refreshInboxCount, isConfigured, flushQueue } from './store.js';
import { renderList } from './views/list.js';
import { renderDetail } from './views/detail.js';
import { renderAdd, takeShareParams } from './views/add.js';
import { renderSettings } from './views/settings.js';

const root = $('#app');
const SCROLL_KEY = 'kl.listScroll';
let current = '';

function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const [, view = '', arg = ''] = hash.split('/');
  return { view: view || 'list', arg: decodeURIComponent(arg) };
}

function render() {
  const r = route();
  if (current === 'list') sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
  current = r.view;
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (r.view === 'note' ? 'list' : r.view)));

  if (!isConfigured() && r.view !== 'settings') {
    root.innerHTML = `<div class="empty">
      <h1>はじめに</h1>
      <p>データリポジトリとアクセストークンを登録してください。</p>
      <p><a class="button primary" href="#/settings">設定を開く</a></p>
    </div>`;
    return;
  }

  switch (r.view) {
    case 'note':
      renderDetail(root, r.arg);
      window.scrollTo(0, 0);
      break;
    case 'add':
      renderAdd(root);
      break;
    case 'settings':
      renderSettings(root);
      break;
    default:
      renderList(root);
      requestAnimationFrame(() => window.scrollTo(0, Number(sessionStorage.getItem(SCROLL_KEY)) || 0));
  }
}

// 一覧 → 詳細の遷移に印を付け、詳細の「← 一覧」で履歴を戻れるようにする
root.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/note/"]');
  if (a && current === 'list') {
    e.preventDefault();
    sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
    history.pushState({ fromList: true }, '', a.getAttribute('href'));
    render();
  }
});

async function sync({ quiet = false } = {}) {
  if (!isConfigured()) return;
  const before = data.index ? data.index.generatedAt : null;
  try {
    await refresh();
    refreshInboxCount()
      .then((n) => {
        const pill = $('#inboxPill');
        if (pill) {
          pill.textContent = `受け箱 ${n} 件（未処理）`;
          pill.hidden = !n;
        }
      })
      .catch(() => {});
    if (!quiet) toast('最新の状態にしました', 'ok');
  } catch (e) {
    data.error = e.message;
    toast(data.index ? `更新できませんでした（保存済みの内容を表示中）: ${e.message}` : e.message, 'error');
  }
  // 内容が変わったときだけ描き直す（検索の入力中にリセットしないため）
  const after = data.index ? data.index.generatedAt : null;
  if ((before !== after || !data.index) && (current === 'list' || current === 'note')) render();
}

async function flush() {
  const n = await flushQueue().catch(() => 0);
  if (n) toast(`保留していた ${n} 件を受け箱に送りました`, 'ok');
}

window.addEventListener('hashchange', render);
window.addEventListener('popstate', render);
window.addEventListener('online', flush);
root.addEventListener('kl:reload', () => sync());
document.addEventListener('kl:settings', () => sync({ quiet: true }));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

takeShareParams();
loadCached();
render();
sync({ quiet: true });
flush();
