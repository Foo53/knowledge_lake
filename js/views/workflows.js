// Workflows（P1・閲覧のみ）：workflows 分類の実項目を一覧し、手順・使用する知識を表示する。
// 手順の依存が明示されていないので、有向グラフにはせず「記載順の手順」として出す。実行 UI は持たない。
import { esc } from '../util.js';
import { marked } from '../../vendor/marked.esm.js';
import DOMPurify from '../../vendor/purify.es.mjs';
import { extractSteps } from '../kb/digest.js';

export { extractSteps };
import { relLabel } from './inspector.js';

const inline = (s) => DOMPurify.sanitize(marked.parseInline(s), { ALLOWED_TAGS: ['b', 'strong', 'em', 'code'], ALLOWED_ATTR: [] });

export function mountWorkflows(root, app) {
  function update() {
    const list = app.model.index.entries.filter((e) => e.genre === 'workflows').sort((a, b) => (a.title < b.title ? -1 : 1));
    const s = app.state;
    const cur = list.find((e) => e.id === s.sel) || null;
    const sec = cur ? app.model.sections.get(cur.id) : null;
    const steps = sec ? extractSteps(sec.markdown) : { items: [] };
    const uses = cur ? app.relations(cur.id).filter((r) => r.explicit && r.items.some((i) => i.dir === 'out')) : [];
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="crumb">WORKFLOWS</div><h1>ワークフロー</h1>
        <p>収集済みの ${list.length} 件の手順書（閲覧のみ）。手順は本文の記載どおりで、実行・編集はできません。</p></div></div>
      <div class="wf-layout">
        <div class="panel"><ul class="wf-list">${list.map((e) => `<li><button type="button" data-sel="${esc(e.id)}" aria-current="${e.id === s.sel}">${esc(e.title.replace(/^ワークフロー:\s*/, ''))}</button></li>`).join('')}</ul></div>
        <div class="panel" style="padding:16px">${cur ? `
          <h2 style="margin:0 0 4px;font-size:19px">${esc(cur.title)}</h2>
          <p class="muted" style="margin:0 0 12px">${esc(cur.oneLine)}</p>
          <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"><span class="ver ver-${esc(cur.verified)}">${esc(cur.verified)}</span><span class="mat mat-${esc(cur.maturity)}">${esc(cur.maturity)}</span>
            <button class="btn sm" type="button" data-graph="${esc(cur.id)}">グラフで中心に表示</button></div>
          <h3 style="font-size:14px;margin:8px 0">手順 <span class="small muted">${esc(steps.kind)}</span></h3>
          ${steps.items.length ? `<ol class="steps">${steps.items.map((t) => `<li>${inline(t)}</li>`).join('')}</ol>` : `<p class="muted small">${sec ? '本文に手順の構造が見つかりません。詳細パネルの本文を参照してください。' : '本文を読み込み中です…'}</p>`}
          <h3 style="font-size:14px;margin:18px 0 8px">使用する知識・ツール <span class="small muted">本文中の明示リンク ${uses.length} 件</span></h3>
          ${uses.length ? `<ul class="rel-list">${uses.map((r) => {
            const o = app.entry(r.other);
            return `<li><button class="rel-item" type="button" data-pick="${esc(o.id)}"><span class="gdot" style="--g:${app.genre(o.genre).ui}"></span><span class="t">${esc(o.title)}</span><span class="k">${esc(relLabel(r))}</span></button></li>`;
          }).join('')}</ul>` : '<p class="muted small">明示リンクはありません。</p>'}`
          : '<div class="empty-state"><h2>ワークフローを選んでください</h2><p>左の一覧から選ぶと、手順と使用する知識を表示します。</p></div>'}
        </div>
      </div></div>`;
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel]');
    if (b) return app.select(b.dataset.sel);
    const p = e.target.closest('[data-pick]');
    if (p) return app.select(p.dataset.pick, { view: 'library' });
    const g = e.target.closest('[data-graph]');
    if (g) app.go({ view: 'galaxy', sel: g.dataset.graph });
  });
  update();
  return { name: 'workflows', update, dataChanged: update, dispose() {} };
}
