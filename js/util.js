// 小さな共通関数

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg, kind = 'info') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 3200);
}

export const LABELS = {
  status: { todo: '未着手', reading: '読書中', done: '読んだ', tried: '試した', archived: '保管' },
  verification: { verified: '確認済み', partial: '一部確認', unverified: '未確認' },
  type: {
    article: '記事', docs: '公式Docs', paper: '論文', video: '動画', repo: 'リポジトリ',
    'sns-post': 'SNS投稿', thread: 'スレッド', other: 'その他',
  },
  role: { primary: '一次情報', sns: 'SNS', mirror: '転載', index: 'まとめ', related: '参考' },
};

export function fmtDate(s) {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d)) return String(s);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function fmtAgo(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}時間前`;
  return `${Math.round(h / 24)}日前`;
}

// 共有テキストなどから最初の URL を取り出す
export function extractUrl(...texts) {
  for (const t of texts) {
    const m = String(t || '').match(/https?:\/\/[^\s<>"'「」『』（）]+/);
    if (m) return m[0].replace(/[.,、。)\]}>!?]+$/, '');
  }
  return '';
}

export function isHttpUrl(s) {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch (e) {
    return false;
  }
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (e) {
    return url;
  }
}

// コードブロックを 1 行ずつの要素に分ける。狭い画面でも横スクロールせずに折り返して読めるようにするため。
// 折り返した続きは行頭の字下げ + 2 文字ぶん下げる（CSS の .code-ln と --i）。
// 改行文字は各行の末尾に残すので、textContent（コピー）は元のコードと同じになる。
// 木構造の図（├── など）は枝の記号の後ろを字下げの位置にする。
export function splitCodeLines(root) {
  root.querySelectorAll('pre').forEach((pre) => {
    const host = pre.querySelector('code') || pre;
    const text = host.textContent;
    if (host.querySelector('.code-ln')) return;
    // 改行をまたぐ子要素（色付けなど）があると行に分けられない
    if ([...host.children].some((c) => c.textContent.indexOf('\n') >= 0)) return;
    const lines = [[]];
    [...host.childNodes].forEach((n) => {
      if (n.nodeType !== 3) return lines[lines.length - 1].push(n);
      n.nodeValue.split('\n').forEach((part, i) => {
        if (i > 0) lines.push([]);
        if (part) lines[lines.length - 1].push(document.createTextNode(part));
      });
    });
    if (!lines[lines.length - 1].length) lines.pop();
    host.textContent = '';
    lines.forEach((nodes, i) => {
      const ln = document.createElement('span');
      ln.className = 'code-ln';
      const indent = (nodes[0] && nodes[0].nodeType === 3 ? nodes[0].nodeValue.match(/^[ │├└─]*/)[0].length : 0);
      if (indent) ln.style.setProperty('--i', Math.min(indent, 24));
      nodes.forEach((n) => ln.appendChild(n));
      if (i < lines.length - 1 || /\n$/.test(text)) ln.appendChild(document.createTextNode('\n'));
      host.appendChild(ln);
    });
  });
}
