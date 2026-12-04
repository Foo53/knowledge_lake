// 追加画面：URL と一言メモを受け箱に送る（Android の共有メニューからもここに来る）
import { esc, $, toast, extractUrl, isHttpUrl } from '../util.js';
import { isConfigured, addToInbox, makeInboxItem, getQueue, flushQueue } from '../store.js';

const SHARE_KEY = 'kl.share';

export function takeShareParams() {
  const q = new URLSearchParams(location.search);
  if (!q.has('url') && !q.has('text') && !q.has('title')) return false;
  const shared = { title: q.get('title') || '', text: q.get('text') || '', url: q.get('url') || '' };
  sessionStorage.setItem(SHARE_KEY, JSON.stringify(shared));
  history.replaceState(null, '', `${location.pathname}#/add`);
  return true;
}

function takeShared() {
  try {
    const s = JSON.parse(sessionStorage.getItem(SHARE_KEY));
    sessionStorage.removeItem(SHARE_KEY);
    return s;
  } catch (e) {
    return null;
  }
}

export function renderAdd(root) {
  if (!isConfigured()) {
    root.innerHTML = `<div class="empty">先に<a href="#/settings">設定</a>でデータリポジトリとトークンを登録してください。</div>`;
    return;
  }
  const shared = takeShared();
  const sharedText = shared ? [shared.title, shared.text].filter(Boolean).join('\n') : '';
  const url = shared ? extractUrl(shared.url, shared.text, shared.title) : '';
  const queued = getQueue().length;

  root.innerHTML = `
    <section class="form">
      <h1>受け箱に追加</h1>
      <p class="muted">毎週の自動更新（<code>/kb-update</code>）で読まれ、重複や古いものを除いてナレッジベースに追加されます。X などログインが要るページは、会話中の作業で読みます。</p>
      ${queued ? `<div class="notice">未送信が ${queued} 件あります（通信が戻ると自動で送ります） <button class="link" id="flush">今すぐ送る</button></div>` : ''}
      <label>URL<input id="url" type="url" inputmode="url" placeholder="https://..." value="${esc(url)}" required></label>
      <label>一言メモ（任意）<textarea id="memo" rows="3" placeholder="何が気になったか、どこが面白そうか"></textarea></label>
      ${sharedText ? `<details class="shared"><summary>共有されたテキスト</summary><pre>${esc(sharedText)}</pre></details>` : ''}
      <button class="primary" id="save">受け箱に送る</button>
    </section>`;

  const urlEl = $('#url', root);
  const memoEl = $('#memo', root);
  if (url) memoEl.focus();
  else urlEl.focus();

  const flush = $('#flush', root);
  if (flush)
    flush.addEventListener('click', async () => {
      const n = await flushQueue();
      toast(n ? `${n} 件送りました` : 'まだ送れませんでした', n ? 'ok' : 'warn');
      renderAdd(root);
    });

  const save = $('#save', root);
  save.addEventListener('click', async () => {
    const u = urlEl.value.trim() || extractUrl(urlEl.value);
    if (!isHttpUrl(u)) {
      toast('URL を確認してください（https:// から）', 'warn');
      urlEl.focus();
      return;
    }
    save.disabled = true;
    save.textContent = '送信中…';
    try {
      const entry = makeInboxItem({ url: u, memo: memoEl.value.trim(), sharedText, via: shared ? 'share' : 'manual' });
      const r = await addToInbox(entry);
      toast(r.queued ? '通信できないため端末に保留しました。あとで自動で送ります' : '受け箱に追加しました', r.queued ? 'warn' : 'ok');
      renderAdd(root);
    } catch (e) {
      toast(e.message, 'error');
      save.disabled = false;
      save.textContent = '受け箱に送る';
    }
  });
}
