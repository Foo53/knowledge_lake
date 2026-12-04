// Analytics：件数・分類・検証・成熟度・評価分布・タグ。分母と更新日を明示し、各集計から一覧へ移動できる。
// データにない比較期間・増加率・品質の測定値は表示しない。
import { esc } from '../util.js';
import { stats } from '../kb/core.js';
import { GENRES, SCORE_LABELS } from '../kb/genres.js';

const VER_COLOR = { 文献確認: '#78D4B1', 部分確認: '#E6BE82', 未確認: '#E99AA9' };

export function mountAnalytics(root, app) {
  function update() {
    const filteredOn = app.hasFilters();
    const list = filteredOn ? app.filtered() : app.model.index.entries;
    const all = app.model.index.entries.length;
    const st = stats(list);
    const n = st.total;
    const pct = (v) => (n ? ((v / n) * 100).toFixed(1) : '0.0');
    const genres = GENRES.filter((g) => st.genres.has(g.id)).map((g) => [g, st.genres.get(g.id)])
      .concat([...st.genres].filter(([id]) => !GENRES.some((g) => g.id === id)).map(([id, v]) => [app.genre(id), v]))
      .sort((a, b) => b[1] - a[1]);
    const gMax = Math.max(1, ...genres.map((x) => x[1]));
    const verified = new Map(st.verified);
    const matMax = Math.max(1, ...st.maturity.map((x) => x[1]));
    const tagMax = Math.max(1, ...(st.tags[0] ? [st.tags[0][1]] : [1]));
    const bar = (label, v, max, attrs, color) => `<button class="bar-row" type="button" ${attrs}><span class="lab" title="${esc(label)}">${esc(label)}</span><span class="track"><span class="fill" style="width:${(v / max) * 100}%;--g:${color || 'var(--accent)'}"></span></span><span class="n">${v}</span></button>`;
    const practical = list.filter((e) => e.maturity === '実用段階').length;
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="crumb">分析 / 現在の索引スナップショット</div><h1>Knowledge Analytics</h1>
        <p>索引の生成：<span class="mono">${esc(app.model.index.generatedAt || '不明')}</span>。分母は${filteredOn ? `<b>絞り込み後の ${n} 件</b>（全 ${all} 件）` : `全 ${all} 件`}。過去のスナップショットが無いため増減は表示しません。</p></div>
        ${filteredOn ? '<button class="btn" type="button" data-act="clear">絞り込みを解除して全件で見る</button>' : ''}</div>
      <div class="grid-4">
        <div class="panel big-kpi"><small>ナレッジ</small><b style="color:var(--accent)">${n}</b><span>${filteredOn ? `全 ${all} 件中` : '全データ'}</span></div>
        <div class="panel big-kpi"><small>分類</small><b style="color:var(--violet)">${st.genres.size}</b><span>${GENRES.filter((g) => !g.doc && st.genres.has(g.id)).length} 分野 + ${GENRES.filter((g) => g.doc && st.genres.has(g.id)).length} 文書分類</span></div>
        <div class="panel big-kpi"><small>実用段階</small><b style="color:var(--good)">${practical}</b><span>${pct(practical)}% / ${n} 件</span></div>
        <div class="panel big-kpi"><small>未確認</small><b style="color:var(--warn)">${verified.get('未確認') || 0}</b><span>${pct(verified.get('未確認') || 0)}% / ${n} 件</span></div>
      </div>
      <div class="grid-2">
        <div class="panel"><div class="panel-h"><h2>分類別ナレッジ件数</h2><span class="small muted">分母 ${n} 件・クリックで一覧へ</span></div>
          <div class="bars">${genres.map(([g, v]) => bar(g.name, v, gMax, `data-go="genre" data-v="${esc(g.id)}"`, g.ui)).join('')}</div></div>
        <div style="display:grid;gap:14px;align-content:start">
          <div class="panel"><div class="panel-h"><h2>検証状況</h2><span class="small muted">文献確認 ≠ 動作確認</span></div>
            <div class="stack" role="img" aria-label="検証状況の割合">${st.verified.map(([k, v]) => `<i style="width:${(v / Math.max(1, n)) * 100}%;background:${VER_COLOR[k] || '#93A9BA'}"></i>`).join('')}</div>
            <div class="bars">${st.verified.map(([k, v]) => bar(`${k}（${pct(v)}%）`, v, n || 1, `data-go="ver" data-v="${esc(k)}"`, VER_COLOR[k])).join('')}</div></div>
          <div class="panel"><div class="panel-h"><h2>成熟度</h2></div>
            <div class="bars">${st.maturity.map(([k, v]) => bar(k, v, matMax, `data-go="mat" data-v="${esc(k)}"`, k === '実用段階' ? '#78D4B1' : k === '開発停止・非推奨' ? '#E99AA9' : '#8F9DFF')).join('')}</div></div>
        </div>
        <div class="panel"><div class="panel-h"><h2>評価の分布</h2><span class="small muted">調査者の主観評価（1–5）</span></div>
          <div class="bars">${SCORE_LABELS.map((l, i) => {
            const d = st.scoreDist[i].dist;
            return `<div class="bar-row" style="cursor:default"><span class="lab">${l}</span><span class="stack" style="margin:0;height:10px" role="img" aria-label="${l}：${d.map((c, j) => `${j + 1}点 ${c}件`).join('、')}">${d.map((c, j) => `<i style="width:${(c / Math.max(1, n)) * 100}%;background:rgba(121,201,214,${0.18 + j * 0.2})" title="${j + 1} 点：${c} 件"></i>`).join('')}</span><span class="n">${(d.reduce((s, c, j) => s + c * (j + 1), 0) / Math.max(1, n - st.scoreDist[i].missing)).toFixed(2)}</span></div>`;
          }).join('')}</div><p class="note-box">右端は平均。濃いほど高評価。欠損 ${st.scoreDist[0].missing} 件は集計から除外。</p></div>
        <div class="panel"><div class="panel-h"><h2>よく使われるタグ</h2><span class="small muted">上位 15・全 ${st.tags.length} 種</span></div>
          <div class="bars">${st.tags.slice(0, 15).map(([k, v]) => bar('#' + k, v, tagMax, `data-go="tag" data-v="${esc(k)}"`)).join('')}</div></div>
      </div>
    </div>`;
  }
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="clear"]')) return app.clearFilters();
    const b = e.target.closest('[data-go]');
    if (!b) return;
    app.go({ view: 'library', [b.dataset.go]: [b.dataset.v], page: 1 });
  });
  update();
  return { name: 'analytics', update, dataChanged: update, dispose() {} };
}
