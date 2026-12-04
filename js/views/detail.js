// 詳細画面：要約・出典・関連
import { marked } from '../../vendor/marked.esm.js';
import DOMPurify from '../../vendor/purify.es.mjs';
import { esc, $$, LABELS, fmtDate, hostOf, isHttpUrl } from '../util.js';
import { data, noteById } from '../store.js';
import { genreChip } from './list.js';

marked.setOptions({ gfm: true, breaks: false });

function renderBody(body) {
  // 「## 関連」節は画面下部の関連一覧と重複するので除く
  const main = body.replace(/(^|\n)## 関連[\s\S]*$/, '');
  // Obsidian 形式の [[id]] / [[id|表示名]] をアプリ内リンクにする
  const linked = main.replace(/\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => {
    const n = noteById(id);
    return `[${(label || (n && n.title) || id).replace(/[[\]]/g, '')}](#/note/${id})`;
  });
  const html = DOMPurify.sanitize(marked.parse(linked));
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  for (const a of wrap.querySelectorAll('a[href]')) {
    if (!a.getAttribute('href').startsWith('#')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  }
  return wrap.innerHTML;
}

function sourceItem(s) {
  const safe = isHttpUrl(s.url);
  return `<li>
    <span class="role role-${esc(s.role)}">${esc(LABELS.role[s.role] || s.role || '')}</span>
    ${safe ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(s.url))}</a>` : esc(s.url)}
    ${s.memo ? `<div class="muted small">メモ: ${esc(s.memo)}</div>` : ''}
  </li>`;
}

function relatedItem(r) {
  const n = noteById(r.id);
  if (!n) return '';
  const g = data.genreMap.get(n.genre);
  return `<li><a class="related" href="#/note/${encodeURIComponent(n.id)}">
    <span class="dot" style="--g:${esc(g ? g.color : '#888')}"></span>
    <span><strong>${esc(n.title)}</strong><br><span class="muted small">${esc(r.reason || n.oneliner)}</span></span>
  </a></li>`;
}

export function renderDetail(root, id) {
  const n = noteById(id);
  if (!n) {
    root.innerHTML = `<div class="empty">ノートが見つかりません（${esc(id)}）<br><a href="#/notes">ノート一覧へ戻る</a></div>`;
    return;
  }
  const g = data.genreMap.get(n.genre);
  const related = (n.related || []).map(relatedItem).filter(Boolean);
  root.innerHTML = `
    <article class="detail">
      <a class="back" href="#/notes" data-back>← ノート一覧</a>
      <h1>${esc(n.title)}</h1>
      <p class="lead">${esc(n.oneliner)}</p>
      <div class="meta">
        <span class="prio prio-${esc(n.priority)}" title="優先度">${esc(n.priority)}</span>
        ${genreChip(g)}
        <span class="status status-${esc(n.status)}">${esc(LABELS.status[n.status] || n.status)}</span>
        <span class="verif verif-${esc(n.verification)}">${esc(LABELS.verification[n.verification])}</span>
        <span class="muted">${esc(LABELS.type[n.type] || n.type)}${n.author ? ' · ' + esc(n.author) : ''}${n.published ? ' · ' + esc(n.published) : ''}</span>
      </div>
      <div class="tags">${n.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>
      ${n.memo ? `<div class="mymemo"><strong>自分のメモ</strong><p>${esc(n.memo)}</p></div>` : ''}
      <div class="body">${renderBody(n.body || '')}</div>
      <h2>出典</h2>
      <ul class="sources">${n.sources.map(sourceItem).join('')}</ul>
      ${related.length ? `<h2>関連ノート</h2><ul class="relateds">${related.join('')}</ul>` : ''}
      <p class="muted small">追加 ${esc(fmtDate(n.createdAt))} · 更新 ${esc(fmtDate(n.updatedAt))} · id: ${esc(n.id)}</p>
    </article>`;

  // 一覧から来たときは履歴を戻る（スクロール位置と絞り込みを保つため）
  $$('[data-back]', root).forEach((a) =>
    a.addEventListener('click', (e) => {
      if (history.state && history.state.fromList) {
        e.preventDefault();
        history.back();
      }
    })
  );
}
