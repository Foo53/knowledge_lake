// Timeline：更新日（調査記録の更新日）でグループ化。公開日・初回登録日ではない。
// 過去のスナップショットが無い間は「履歴が未蓄積」と明示し、架空の推移は作らない。
import { esc } from '../util.js';
import { marked } from '../../vendor/marked.esm.js';
import DOMPurify from '../../vendor/purify.es.mjs';

export function mountTimeline(root, app) {
  let order = 'desc';
  function update() {
    const groups = new Map();
    app.model.index.entries.forEach((e) => {
      const k = e.updated || '不明';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    });
    const days = [...groups.keys()].sort((a, b) => (a < b ? 1 : -1) * (order === 'desc' ? 1 : -1));
    const cl = app.model.changelog;
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="crumb">TIMELINE</div><h1>更新履歴</h1>
        <p>項目の「更新日」（調査記録を更新した日）でまとめています。公開日や初回登録日ではありません。</p></div>
        <div class="seg" role="group" aria-label="並び順"><button type="button" data-order="desc" aria-pressed="${order === 'desc'}">新しい順</button><button type="button" data-order="asc" aria-pressed="${order === 'asc'}">古い順</button></div></div>
      ${days.length <= 1 ? `<p class="notice">更新日は ${esc(days[0] || '—')} の 1 日だけです。<b>過去の履歴は未蓄積</b>のため、推移や増加率は表示しません。今後スナップショットが増えると、日付ごとの差分をここに表示できます。</p>` : ''}
      <div style="display:grid;gap:18px;margin-top:16px">${days.map((d) => {
        const list = groups.get(d);
        const byG = new Map();
        list.forEach((e) => byG.set(e.genre, (byG.get(e.genre) || 0) + 1));
        return `<div class="tl-day"><div><div class="date">${esc(d)}</div><div class="small muted">${list.length} 件を更新</div></div>
          <div class="tl-rail">
            <div class="row" style="display:flex;flex-wrap:wrap;gap:6px">${[...byG].sort((a, b) => b[1] - a[1]).map(([g, n]) => `<button class="chip" type="button" data-genre="${esc(g)}"><span class="gdot" style="--g:${app.genre(g).ui}"></span>${esc(app.genre(g).short)} ${n}</button>`).join('')}</div>
            <p class="small muted">分類を押すと一覧で開きます。</p>
          </div></div>`;
      }).join('')}</div>
      ${cl ? `<div class="panel" style="margin-top:22px"><div class="panel-h"><h2>ナレッジベースの変更履歴</h2><span class="small muted">CHANGELOG.md（データ側の記録）</span></div>
        <div class="body-md changelog" style="padding:0 14px 14px">${DOMPurify.sanitize(marked.parse(cl.replace(/^# .*\n/, '')), { FORBID_TAGS: ['img', 'style', 'form', 'input'] })}</div></div>` : ''}
    </div>`;
    root.querySelectorAll('.changelog a[href]').forEach((a) => {
      if (/^https?:/i.test(a.getAttribute('href'))) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      } else a.removeAttribute('href');
    });
  }
  root.addEventListener('click', (e) => {
    const o = e.target.closest('[data-order]');
    if (o) {
      order = o.dataset.order;
      return update();
    }
    const g = e.target.closest('[data-genre]');
    if (g) app.go({ view: 'library', genre: [g.dataset.genre], page: 1 });
  });
  update();
  return { name: 'timeline', update, dataChanged: update, dispose() {} };
}
