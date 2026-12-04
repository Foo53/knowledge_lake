// Inspector：選択した項目の詳細（実データ）。関係はすべて根拠付きで表示する。
// 冒頭に一言説明・使いどころ（本文から抜粋）を置き、関係と本文はタブに分ける。選択が無いときは「はじめかた」を出す。
import { marked } from '../../vendor/marked.esm.js';
import DOMPurify from '../../vendor/purify.es.mjs';
import { esc, toast } from '../util.js';
import { SCORE_LABELS } from '../kb/genres.js';
import { joinRel } from '../kb/core.js';
import { digest, extractSteps } from '../kb/digest.js';

marked.setOptions({ gfm: true, breaks: false });

export const KIND_LABEL = {
  reference: '明示リンク',
  alternative: '類似・代替（明示）',
  complement: '組み合わせ（明示）',
  tag_similarity: '共通タグ（推定）',
};

export function relLabel(rel) {
  const x = rel.items.find((i) => !i.edge.inferred) || rel.items[0];
  const k = KIND_LABEL[x.edge.kind] || x.edge.kind;
  if (x.edge.inferred) return k;
  const dirs = new Set(rel.items.filter((i) => !i.edge.inferred).map((i) => i.dir));
  return k + (dirs.size === 2 ? ' ⇄' : dirs.has('out') ? ' →' : ' ←');
}

function scoreBar(v) {
  return `<span class="score" aria-label="${v == null ? '評価なし' : v + ' / 5'}">${[1, 2, 3, 4, 5].map((i) => `<i class="${v != null && i <= v ? 'on' : ''}"></i>`).join('')}</span>`;
}

let linkMap = null;
let linkMapFor = null;
function anchorMap(model) {
  if (linkMapFor === model.index) return linkMap;
  linkMap = new Map();
  const perFile = new Map();
  model.index.entries.forEach((e) => {
    linkMap.set(e.file + '#' + e.anchor, e.id);
    perFile.set(e.file, (perFile.get(e.file) || []).concat(e.id));
  });
  perFile.forEach((ids, f) => ids.length === 1 && linkMap.set(f + '#', ids[0]));
  linkMapFor = model.index;
  return linkMap;
}

export function renderMarkdown(md, entry, app) {
  // 見出しとメタ行は上に別表示しているので外す
  const body = md.replace(/^#{1,6} .*\n?/, '').replace(/^\s*<!--\s*kb:[^>]*-->\s*\n?/m, '');
  const html = DOMPurify.sanitize(marked.parse(body), { FORBID_TAGS: ['img', 'style', 'form', 'input'], FORBID_ATTR: ['style'] });
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  const map = anchorMap(app.model);
  wrap.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (/^https?:\/\//i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return;
    }
    let id = null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      const at = href.indexOf('#');
      const p = at >= 0 ? href.slice(0, at) : href;
      let anchor = at >= 0 ? href.slice(at + 1) : '';
      try {
        anchor = decodeURIComponent(anchor);
      } catch (e) {
        /* そのまま */
      }
      let file = entry.file;
      if (p) {
        try {
          file = joinRel(entry.file, decodeURIComponent(p));
        } catch (e) {
          file = joinRel(entry.file, p);
        }
      }
      id = map.get(file + '#' + anchor) || null;
    }
    if (id) {
      a.setAttribute('href', '#');
      a.dataset.sel = id;
      a.title = 'この項目を選択';
    } else {
      const span = document.createElement('span');
      span.className = 'unresolved';
      span.title = `アプリ内で解決できないリンク（${href}）`;
      span.textContent = a.textContent;
      a.replaceWith(span);
    }
  });
  wrap.querySelectorAll('pre').forEach((pre) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm copy-code';
    b.textContent = 'コピー';
    pre.appendChild(b);
  });
  return wrap.innerHTML;
}

function copy(text, label) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast(`${label}をコピーしました`, 'ok'), () => toast('コピーできませんでした', 'error'));
  } else toast('この環境ではコピーできません', 'warn');
}

// 関係の種類ごとのグループ（詳細パネルとグラフ左のリストで共通）
export const REL_GROUPS = [
  ['alternative', '類似・代替', '代わりになるもの（本文で明示）'],
  ['complement', '組み合わせ・連携', '一緒に使うもの（本文で明示）'],
  ['reference', '本文で参照', '本文中のリンク'],
  ['tag_similarity', '話題が近い（推定）', '珍しいタグを共有'],
];
export function relGroup(rel) {
  const x = rel.items.find((i) => !i.edge.inferred);
  return x ? x.edge.kind : 'tag_similarity';
}

const inline = (s) => DOMPurify.sanitize(marked.parseInline(s), { ALLOWED_TAGS: ['b', 'strong', 'em', 'code'], ALLOWED_ATTR: [] });
const stars = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="stars" aria-label="${v} / 5">${'★'.repeat(v)}<span class="off">${'★'.repeat(5 - v)}</span></span>`);
const ICON_CLOSE = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICON_MAX = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
const ICON_MIN = '<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7"/></svg>';

let tabState = { id: null, tab: 'overview' };

function overview(app) {
  const m = app.model;
  const st = app.stats;
  const recent = app.prefs.recent.map((id) => app.entry(id)).filter(Boolean).slice(0, 6);
  const favs = app.prefs.favorites.map((id) => app.entry(id)).filter(Boolean).slice(0, 6);
  const item = (e) => `<li><button class="rel-item" type="button" data-sel="${esc(e.id)}"><span class="gdot" style="--g:${app.genre(e.genre).ui}"></span><span class="t">${esc(e.title)}</span><span class="k">${esc(app.genre(e.genre).short)}</span></button></li>`;
  const isolated = [...m.degree.values()].filter((d) => d === 0).length;
  return `<div class="insp">
    <div class="insp-top"><span>はじめかた</span><span class="grow"></span>
      <button class="icon-btn" type="button" data-act="close" aria-label="パネルを閉じる" title="閉じる">${ICON_CLOSE}</button></div>
    <h2>${m.index.entries.length} 件のナレッジを探す</h2>
    <ol class="start">
      <li><b>分類を選ぶ</b><span>左の分類か、グラフの分類ラベルを押すと、その中の項目がグラフ左のリストに並びます。</span></li>
      <li><b>星に触れる・押す</b><span>触れると名前と概要、押すとその項目を中心に関係が放射状に広がります。</span></li>
      <li><b>上の検索欄で探す</b><span>名前・説明・タグ・本文から探せます。<kbd>/</kbd> キーで移動できます。</span></li>
    </ol>
    ${favs.length ? `<section><h3>お気に入り</h3><ul class="rel-list">${favs.map(item).join('')}</ul></section>` : ''}
    ${recent.length ? `<section><h3>最近見た項目</h3><ul class="rel-list">${recent.map(item).join('')}</ul></section>` : ''}
    <section><details class="more"><summary>このデータについて</summary>
      <dl class="meta">
        <dt>件数</dt><dd>${m.index.entries.length} 件・${st.genres.size} 分類</dd>
        <dt>明示リンク</dt><dd>${m.explicit.length} 本（本文中の項目間リンク。類似・代替 ${m.explicit.filter((e) => e.kind === 'alternative').length}／組み合わせ ${m.explicit.filter((e) => e.kind === 'complement').length}）</dd>
        <dt>推定関係</dt><dd>${m.tag.edges.length} 本（珍しいタグを 2 個以上共有）</dd>
        <dt>関係なし</dt><dd>${isolated} 件（「発見」画面で一覧できます）</dd>
        <dt>検証状況</dt><dd>${st.verified.map(([k, v]) => `<span class="ver ver-${esc(k)}">${esc(k)} ${v}</span>`).join(' ')}</dd>
        <dt>索引</dt><dd class="mono">${esc(m.index.generatedAt || '不明')}</dd>
      </dl>
      ${m.phase === 'base' || !m.sections.size ? '<p class="small muted">本文を解析中です。明示リンクは解析後に表示されます。</p>' : ''}
    </details></section>
  </div>`;
}

function relRows(app, e, rels, withEvidence) {
  return rels.map((r) => {
    const o = app.entry(r.other);
    if (!o) return '';
    const evid = !withEvidence ? '' : r.items.map((it) => {
      const ev = it.edge.evidence;
      if (it.edge.inferred) {
        return `<p>共通タグ：${ev[0].sharedTags.map((t) => `<span class="tag" data-tag="${esc(t)}">${esc(t)}</span>`).join(' ')}（類似度 ${it.edge.weight}${ev[0].mutual ? '・相互上位' : ''}）</p>`;
      }
      const src = it.dir === 'out' ? e : o;
      return ev.map((x) => `<p>${esc(KIND_LABEL[it.edge.kind])}${it.dir === 'out' ? '（この項目から）' : '（相手の本文から）'}：${esc(x.text)}<br><span class="mono small">${esc(src.file)} : ${x.line} 行目</span></p>`).join('');
    }).join('');
    return `<li>
      <button class="rel-item" type="button" data-sel="${esc(o.id)}" title="${esc(o.title)} を選択">
        <span class="gdot" style="--g:${app.genre(o.genre).ui}"></span><span class="t">${esc(o.title)}</span>
        <span class="k">${esc(app.genre(o.genre).short)}</span>
      </button>
      ${withEvidence ? `<details class="rel-ev"><summary>根拠</summary>${evid}</details>` : ''}
    </li>`;
  }).join('');
}

function tabOverview(app, e, d, sec, rels) {
  const m = app.model;
  let wf = '';
  if (e.genre === 'workflows' && sec) {
    const steps = extractSteps(sec.markdown);
    const uses = rels.filter((r) => r.explicit && r.items.some((i) => i.dir === 'out'));
    wf = `<section><h3>手順 <small>${esc(steps.kind)}</small></h3>
      ${steps.items.length ? `<ol class="steps">${steps.items.map((t) => `<li>${inline(t)}</li>`).join('')}</ol>` : '<p class="small muted">本文に手順の構造が見つかりません。「本文」タブを参照してください。</p>'}</section>
      ${uses.length ? `<section><h3>この手順で使う知識・ツール <small>${uses.length} 件</small></h3><ul class="rel-list">${relRows(app, e, uses, false)}</ul></section>` : ''}`;
  }
  const pts = d.points.length
    ? `<section><h3>使いどころ <small>本文から抜粋</small></h3><dl class="points">${d.points.map((p) => `<dt>${esc(p.label)}</dt><dd>${inline(p.text)}</dd>`).join('')}</dl></section>`
    : '';
  const top = rels.slice(0, 4);
  return `${wf}${pts}
    ${d.install ? `<section><h3>導入</h3><p class="install">${inline(d.install)}</p></section>` : ''}
    ${d.caution ? `<section><h3>注意点</h3><p class="caution">${inline(d.caution)}</p></section>` : ''}
    ${top.length ? `<section><h3>つながる項目 <small>${rels.length} 件</small></h3><ul class="rel-list">${relRows(app, e, top, false)}</ul>
      ${rels.length > top.length ? `<button class="btn sm ghost" type="button" data-tab="rel">関係をすべて見る（${rels.length} 件）→</button>` : ''}</section>` : `<section><h3>つながる項目</h3><p class="small muted">${m.sections.size ? 'この項目には、明示リンクもタグの重なりによる推定関係もありません。' : '本文を解析中です…'}</p></section>`}
    <section><h3>タグ</h3><div class="row">${e.tags.map((t) => `<button type="button" class="tag" data-tag="${esc(t)}" title="タグ「${esc(t)}」で一覧を絞り込み">#${esc(t)}</button>`).join('') || '<span class="muted small">タグなし</span>'}</div></section>
    <section><details class="more"><summary>評価の内訳 <small>調査者の主観・5 段階</small></summary>
      <div class="scores">${SCORE_LABELS.map((l, i) => `<span>${l}</span><span class="bar"><i style="width:${e.scores[i] == null ? 0 : e.scores[i] * 20}%"></i></span><b>${e.scores[i] == null ? '—' : e.scores[i]}</b>`).join('')}</div>
    </details></section>
    <section><details class="more"><summary>詳細情報</summary>
      <dl class="meta">
        <dt>種別</dt><dd>${esc(e.type || '不明')}</dd>
        <dt>検証状況</dt><dd><span class="ver ver-${esc(e.verified)}">${esc(e.verified)}</span> <span class="small muted">（文献の確認状況。動作確認ではない）</span></dd>
        <dt>更新日</dt><dd class="mono">${esc(e.updated || '不明')}</dd>
        <dt>出典ファイル</dt><dd class="mono small">${esc(e.file || '不明')}${e.anchor ? '#' + esc(e.anchor) : ''}</dd>
        <dt>ID</dt><dd class="mono small">${esc(e.id)}</dd>
      </dl>
      <div class="row" style="margin-top:8px"><button class="btn sm" type="button" data-act="copy-id">ID をコピー</button><button class="btn sm" type="button" data-act="copy-link">リンクをコピー</button></div>
      ${m.unresolved.some((u) => u.from === e.id) ? `<p class="small muted">本文中の ${m.unresolved.filter((u) => u.from === e.id).length} 件のリンクは項目に対応しないため関係にしていません。</p>` : ''}
    </details></section>`;
}

function tabRelations(app, e, rels) {
  const s = app.state;
  if (!rels.length) return `<p class="small muted">${app.model.sections.size ? 'この項目には、明示リンクもタグの重なりによる推定関係もありません。' : '本文を解析中です…'}</p>`;
  const groups = new Map(REL_GROUPS.map(([k]) => [k, []]));
  rels.forEach((r) => groups.get(relGroup(r)).push(r));
  return `<p class="small muted">「根拠」を開くと、明示リンクはファイルと行、推定は共通タグを表示します。${s.rel === 'explicit' ? '（明示のみ表示中）' : ''}</p>
    ${REL_GROUPS.filter(([k]) => groups.get(k).length).map(([k, label, desc]) => `<section class="rel-group"><h3>${esc(label)} <small>${groups.get(k).length} 件・${esc(desc)}</small></h3>
      <ul class="rel-list">${relRows(app, e, groups.get(k), true)}</ul></section>`).join('')}`;
}

function tabBody(app, e, sec, ext) {
  const m = app.model;
  return `${ext.length ? `<section><h3>出典・外部リンク <small>${ext.length} 件</small></h3><ul class="sources">${ext.slice(0, 12).map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.text || x.url)}</a>${x.label ? ` <span class="small muted">${esc(x.label)}</span>` : ''}</li>`).join('')}</ul></section>` : ''}
    <section><h3>本文 <small>${sec ? `${esc(e.file)} : ${sec.start + 1}–${sec.end} 行` : ''}</small>
      ${sec ? '<button class="btn sm ghost" type="button" data-act="copy-md">Markdown をコピー</button>' : ''}</h3>
      ${sec ? `<div class="body-md">${renderMarkdown(sec.markdown, e, app)}</div>` : `<p class="small muted">${m.sections.size ? '本文の節が見つかりません（file / anchor を確認してください）。' : '本文を読み込み中です…'}</p>`}
    </section>`;
}

export function renderInspector(el, app) {
  const s = app.state;
  const e = s.sel ? app.entry(s.sel) : null;
  const maxed = app.inspMax && app.inspMax();
  if (!e) {
    el.innerHTML = overview(app);
    bind(el, app, null);
    return;
  }
  if (tabState.id !== e.id) tabState = { id: e.id, tab: 'overview' };
  const tab = tabState.tab;
  const m = app.model;
  const g = app.genre(e.genre);
  const rels = app.relations(e.id);
  const sec = m.sections.get(e.id);
  const ext = (m.external.get(e.id) || []).filter((x, i, arr) => arr.findIndex((y) => y.url === x.url) === i);
  const d = sec ? digest(sec.markdown) : { points: [], install: '', caution: '', url: '' };
  const url = d.url || (ext[0] && ext[0].url) || '';
  const fav = app.isFavorite(e.id);
  const tabBtn = (k, label) => `<button type="button" role="tab" id="itab-${k}" aria-controls="ipanel" aria-selected="${tab === k}" tabindex="${tab === k ? 0 : -1}" data-tab="${k}">${label}</button>`;
  const panel = tab === 'rel' ? tabRelations(app, e, rels) : tab === 'body' ? tabBody(app, e, sec, ext) : tabOverview(app, e, d, sec, rels);

  el.innerHTML = `<div class="insp${maxed ? ' wide' : ''}">
    <button class="insp-sheet-handle" type="button" data-act="sheet" aria-label="詳細パネルを広げる／縮める"></button>
    <div class="insp-top"><span>詳細</span><span class="grow"></span>
      <button class="icon-btn hide-mobile" type="button" data-act="max" aria-pressed="${Boolean(maxed)}" aria-label="${maxed ? '元の大きさに戻す' : '大きく開く'}" title="${maxed ? '元の大きさに戻す（Esc）' : '大きく開く（本文を広く読む）'}">${maxed ? ICON_MIN : ICON_MAX}</button>
      <button class="icon-btn" type="button" data-act="fav" aria-pressed="${fav}" aria-label="${fav ? 'お気に入りから外す' : 'お気に入りに追加'}" title="お気に入り" style="color:${fav ? 'var(--warn)' : ''}">★</button>
      <button class="icon-btn" type="button" data-act="close" aria-label="パネルを閉じる" title="閉じる（選択は保持）">${ICON_CLOSE}</button>
    </div>
    <div class="row"><span class="chip"><span class="gdot${g.doc ? ' sq' : ''}" style="--g:${g.ui}"></span>${esc(g.name)}</span>${e.types.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>
    <h2>${esc(e.title)}</h2>
    ${e.oneLine ? `<p class="lead">${esc(e.oneLine)}</p>` : '<p class="lead muted">（一言説明なし）</p>'}
    <div class="facts"><span title="実用性（調査者の主観・5 段階）">実用性 ${stars(e.scores[0])}</span><span class="mat mat-${esc(e.maturity)}">${esc(e.maturity)}</span><span class="ver ver-${esc(e.verified)}" title="文献の確認状況（動作確認ではない）">${esc(e.verified)}</span></div>
    <div class="insp-actions">
      ${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">公式・出典を開く <span aria-hidden="true">↗</span></a>` : ''}
      ${s.view !== 'galaxy' ? `<button class="btn${url ? '' : ' primary'}" type="button" data-act="focus">グラフで関係を見る</button>` : '<button class="btn" type="button" data-act="library">一覧で開く</button>'}
    </div>
    <div class="tabs" role="tablist" aria-label="詳細の表示">${tabBtn('overview', '概要')}${tabBtn('rel', `関係 <small>${rels.length}</small>`)}${tabBtn('body', '本文')}</div>
    <div class="tab-panel" id="ipanel" role="tabpanel" aria-labelledby="itab-${tab}">${panel}</div>
  </div>`;
  bind(el, app, e, sec);
}

function bind(el, app, e, sec) {
  const aside = el.closest('.inspector') || el;
  el.onclick = (ev) => {
    const selBtn = ev.target.closest('[data-sel]');
    if (selBtn) {
      ev.preventDefault();
      app.select(selBtn.dataset.sel);
      el.scrollTop = 0;
      return;
    }
    const tabBtn = ev.target.closest('[data-tab]');
    if (tabBtn && e) {
      tabState = { id: e.id, tab: tabBtn.dataset.tab };
      renderInspector(el, app);
      el.scrollTop = 0;
      const t = el.querySelector(`[role=tab][data-tab="${tabState.tab}"]`);
      if (t) t.focus();
      return;
    }
    const tag = ev.target.closest('[data-tag]');
    if (tag) {
      app.go({ view: 'library', tag: [tag.dataset.tag], page: 1 });
      return;
    }
    const cc = ev.target.closest('.copy-code');
    if (cc) {
      const code = cc.parentElement.querySelector('code');
      copy(code ? code.textContent : cc.parentElement.textContent.replace(/コピー$/, ''), 'コード');
      return;
    }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'sheet') {
      aside.classList.toggle('expanded');
      return;
    }
    if (act === 'close') {
      if (app.inspMax && app.inspMax()) app.setInspMax(false);
      if (app.isMobile()) app.select('');
      else {
        app.prefs.inspector = false;
        app.savePrefs();
        app.renderInspector();
        if (app.view && app.view.update) app.view.update(app.state);
      }
    } else if (act === 'max') app.setInspMax(!app.inspMax());
    else if (act === 'fav') {
      const on = app.toggleFavorite(e.id);
      toast(on ? 'お気に入りに追加しました' : 'お気に入りから外しました', 'ok');
    } else if (act === 'focus') app.go({ view: 'galaxy', sel: e.id });
    else if (act === 'library') app.go({ view: 'library', sel: e.id });
    else if (act === 'copy-id') copy(e.id, 'ID ');
    else if (act === 'copy-link') copy(location.href, 'リンク');
    else if (act === 'copy-md' && sec) copy(sec.markdown, 'Markdown ');
  };
  // タブは ←→ で移動
  el.onkeydown = (ev) => {
    const t = ev.target.closest && ev.target.closest('[role=tab]');
    if (!t || (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft')) return;
    const tabs = [...el.querySelectorAll('[role=tab]')];
    const i = tabs.indexOf(t) + (ev.key === 'ArrowRight' ? 1 : -1);
    tabs[(i + tabs.length) % tabs.length].click();
  };
}
