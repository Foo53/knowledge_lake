// 今かかっている絞り込み条件のチップ（グラフと一覧で共通）。× で個別に、「すべて解除」でまとめて外せる。
import { esc } from '../util.js';

export function filterChips(app) {
  const s = app.state;
  const chips = [];
  if (s.q) chips.push(['q', s.q, `検索「${s.q}」`]);
  s.genre.forEach((g) => chips.push(['genre', g, `分類：${app.genre(g).short}`, app.genre(g).ui]));
  s.tag.forEach((t) => chips.push(['tag', t, `#${t}`]));
  s.type.forEach((t) => chips.push(['type', t, `種別：${t}`]));
  s.mat.forEach((t) => chips.push(['mat', t, `成熟度：${t}`]));
  s.ver.forEach((t) => chips.push(['ver', t, `検証：${t}`]));
  if (s.fav) chips.push(['fav', '1', '★ お気に入り']);
  if (!chips.length) return '';
  return `<span class="fc-label">絞り込み中</span>${chips.map(([k, v, l, color]) => `<button type="button" class="chip on" data-rm="${k}" data-v="${esc(v)}" aria-label="${esc(l)} を解除" title="クリックで解除">${color ? `<span class="gdot" style="--g:${color}"></span>` : ''}${esc(l)}<span class="x" aria-hidden="true">×</span></button>`).join('')}${chips.length > 1 ? '<button class="btn sm ghost" type="button" data-act="clear">すべて解除</button>' : ''}`;
}

// root 内の [data-rm] / [data-act=clear] のクリックを処理したら true
export function handleChipClick(e, app) {
  const rm = e.target.closest('[data-rm]');
  if (rm) {
    const k = rm.dataset.rm;
    if (k === 'q') app.go({ q: '', page: 1 });
    else if (k === 'fav') app.go({ fav: false, page: 1 });
    else app.go({ [k]: app.state[k].filter((x) => x !== rm.dataset.v), page: 1 });
    return true;
  }
  if (e.target.closest('[data-act="clear"]')) {
    app.clearFilters();
    return true;
  }
  return false;
}
