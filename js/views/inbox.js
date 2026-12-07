// 受け箱画面：「URL を追加」で送った URL と一言メモの、未処理の一覧と最近の処理結果。
// 未処理 = データリポジトリの inbox/*.json。処理結果 = knowledge-base/research/logs/inbox.md（/kb-update が書く）。
import { esc, $, toast, isHttpUrl, hostOf } from '../util.js';
import { isConfigured, backend, getSettings, getQueue, flushQueue, data as storeData } from '../store.js';

// 読むのにログインが要るサイト（毎週の自動更新では読めず、会話中に Chrome 付きで読む）
const LOGIN_HOSTS = /(^|\.)(x\.com|twitter\.com|threads\.net|threads\.com|instagram\.com|facebook\.com)$/i;
const needsLogin = (u) => LOGIN_HOSTS.test(hostOf(u) || '');
const MAX_ITEMS = 60; // 一度に読む受け箱のファイル数の上限（GitHub API の回数を抑える）
const LOG_LINES = 12;

function fmtWhen(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso || '');
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : '';
}

const link = (u) => (isHttpUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>` : esc(u));
const memoBlock = (memo) => (memo ? `<div class="mymemo">${esc(memo).replace(/\n/g, '<br>')}</div>` : '<div class="muted">（メモなし）</div>');

function itemCard(it, pending) {
  const meta = [];
  if (it.createdAt) meta.push(`<span>${esc(fmtWhen(it.createdAt))}</span>`);
  if (pending) meta.push('<span class="pill">端末に保留中（未送信）</span>');
  if (needsLogin(it.url)) meta.push('<span class="verif-partial">ログインが要る：会話で <code>/kb-update inbox all</code>（Chrome 付き）</span>');
  if (it.attempts) meta.push(`<span class="verif-partial">読めなかった ${esc(it.attempts)} 回${it.lastError ? '：' + esc(it.lastError) : ''}</span>`);
  return `<div class="card inbox-card">
    <div class="inbox-url">${link(it.url)}</div>
    ${memoBlock(it.memo)}
    ${meta.length ? `<div class="meta">${meta.join('')}</div>` : ''}
  </div>`;
}

// 処理記録の 1 行：「- 日付 URL — 結果（メモ：…）」
export function parseLogLine(line) {
  const m = /^- (\d{4}-\d\d-\d\d) (\S+) — (.*)$/.exec(line.trim());
  if (!m) return null;
  let result = m[3];
  let memo = '';
  const mm = /（メモ：(.*)）$/.exec(result);
  if (mm) {
    memo = mm[1];
    result = result.slice(0, mm.index);
  }
  return { date: m[1], url: m[2], result, memo };
}

// 結果の文の中の項目 ID を、ナレッジにあるものだけリンクにする
function linkIds(text, app) {
  return esc(text).replace(/[a-z0-9]+(?:-[a-z0-9]+)+/g, (w) => {
    const e = app && app.entry ? app.entry(w) : null;
    return e ? `<a href="#/library?sel=${encodeURIComponent(w)}" title="${esc(e.title)}">${esc(e.title)}</a>` : w;
  });
}

function logCard(r, app) {
  return `<div class="card inbox-card done">
    <div class="meta"><span>${esc(r.date)}</span><span class="inbox-url">${link(r.url)}</span></div>
    ${r.memo ? memoBlock(r.memo) : ''}
    <div class="inbox-result">${linkIds(r.result, app)}</div>
  </div>`;
}

async function loadPending() {
  const b = backend();
  const names = (await b.list('inbox')).filter((n) => n.endsWith('.json')).sort();
  const pick = names.slice(0, MAX_ITEMS);
  const items = await Promise.all(
    pick.map(async (n) => {
      try {
        const j = JSON.parse(await b.getText(`inbox/${n}`));
        return { file: n, url: String(j.url || ''), memo: String(j.memo || ''), createdAt: String(j.createdAt || ''), attempts: Number(j.attempts) || 0, lastError: j.lastError ? String(j.lastError) : '' };
      } catch (e) {
        return { file: n, url: n, memo: '', createdAt: '', attempts: 0, lastError: `読めませんでした（${e.message}）` };
      }
    }),
  );
  items.sort((a, b2) => (a.createdAt < b2.createdAt ? -1 : 1));
  return { total: names.length, items };
}

async function loadLog() {
  const s = getSettings();
  const base = (s.kbPath || 'knowledge-base').replace(/\/+$/, '');
  try {
    const text = await backend().getText(`${base}/research/logs/inbox.md`);
    return text.split('\n').map(parseLogLine).filter(Boolean).slice(-LOG_LINES).reverse();
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

export function renderInbox(root, app) {
  if (!isConfigured()) {
    root.innerHTML = `<div class="empty">先に<a href="#/settings">設定</a>でデータリポジトリとトークンを登録してください。</div>`;
    return;
  }
  const queue = getQueue();
  root.innerHTML = `
    <section>
      <h1>受け箱</h1>
      <p class="muted">「URL を追加」で送った URL と一言メモは、データリポジトリの <code>inbox/</code> に届きます。<code>/kb-update</code>（毎週月曜 7:00 の自動更新、または会話中）で取り込まれると、ここから消え、項目の本文に「受け箱のメモ」として残ります。</p>
      <div class="statusline" id="inboxStatus"><span class="muted">読み込み中…</span></div>
      <p><a class="button primary" href="#/add">URL を追加</a></p>
      ${queue.length ? `<h2>端末に保留中（${queue.length} 件）</h2><p class="muted">通信できなかったため、まだ送っていません。 <button class="link" id="flush">今すぐ送る</button></p>${queue.map((q) => itemCard(q.item, true)).join('')}` : ''}
      <h2>未処理</h2>
      <div id="inboxPending"><div class="loading-bar"></div></div>
      <h2>最近の処理</h2>
      <p class="muted">取り込んだ・見送った URL と、そのときのメモ（新しい順に ${LOG_LINES} 件）。</p>
      <div id="inboxLog"><div class="loading-bar"></div></div>
    </section>`;

  const flush = $('#flush', root);
  if (flush)
    flush.addEventListener('click', async () => {
      const n = await flushQueue();
      toast(n ? `${n} 件送りました` : 'まだ送れませんでした', n ? 'ok' : 'warn');
      renderInbox(root, app);
    });

  loadPending()
    .then(({ total, items }) => {
      storeData.inboxCount = total;
      updateInboxBadge(total);
      const login = items.filter((i) => needsLogin(i.url)).length;
      $('#inboxStatus', root).innerHTML = total
        ? `<span class="pill">未処理 ${total} 件</span>${login ? `<span>うちログインが要る X など ${login} 件（自動更新では読めません）</span>` : ''}${total > items.length ? `<span class="muted">古い順に ${items.length} 件を表示</span>` : ''}`
        : '<span>未処理はありません</span>';
      $('#inboxPending', root).innerHTML = items.length ? items.map((i) => itemCard(i, false)).join('') : '<div class="empty">未処理の URL はありません</div>';
    })
    .catch((e) => {
      $('#inboxStatus', root).innerHTML = '';
      $('#inboxPending', root).innerHTML = `<div class="notice err">受け箱を読めませんでした：${esc(e.message)}</div>`;
    });

  loadLog()
    .then((rows) => {
      $('#inboxLog', root).innerHTML = rows.length ? rows.map((r) => logCard(r, app)).join('') : '<div class="empty">まだ記録はありません</div>';
    })
    .catch((e) => {
      $('#inboxLog', root).innerHTML = `<div class="notice err">処理の記録を読めませんでした：${esc(e.message)}</div>`;
    });
}

// サイドバーの「受け箱」に未処理の件数を出す
export function updateInboxBadge(n) {
  document.querySelectorAll('[data-view="inbox"]').forEach((a) => {
    let b = a.querySelector('.nav-count');
    if (!n) return b && b.remove();
    if (!b) {
      b = document.createElement('span');
      b.className = 'nav-count';
      (a.querySelector('span') || a).appendChild(b);
    }
    b.textContent = String(n);
    b.title = `未処理 ${n} 件`;
  });
}
