// 詳細パネルの「本文」タブ。
//   整理して表示：手作業の図解（visual/）があり、今の本文から作られていればそれを出す。無いか古ければ、
//                本文 Markdown を構造（ラベル付きの段落・表・箇条書き）から自動で整形して出す。
//   元の文章　　：本文の Markdown をそのまま表示する。
// どちらも本文の情報は削らない（自動整形は並べ替えとまとめ方だけを変える）。
import { esc, splitCodeLines } from '../util.js';
import { renderMarkdown } from './inspector.js';
import { sanitizeVisual } from '../kb/visual.js';

const SCORE_KEYS = ['実用性', '有用性', '導入容易性', '信頼性', '将来性', '独自性'];

// ラベルの分類。上から順に照合する
const RULES = [
  ['skip', /^一言説明$/],
  ['scores', /^評価/],
  ['sources', /^(情報源|出典|参考|参考文献|出典・情報源)$/],
  ['rel', /^(類似・代替|類似|代替|組み合わせ|組み合わせ例|関連|関連項目|他ジャンルの関連項目|連携)$/],
  ['plus', /^(メリット|長所|良い点)$/],
  ['minus', /^(デメリット|デメリット・制約|短所|弱い点|制約)$/],
  ['danger', /^(セキュリティ|セキュリティ上の注意|リスク)$/],
  ['warn', /^(注意|注意点|留意点|前提)$/],
  ['instead', /^(対策|代わりに|改善|実践)$/],
  ['meta', /^(URL|公開|著者|調査日|検証状況|ライセンス|料金|スター数|発表|会議|出版|形式)$/],
];
const TITLES = {
  'Claude Code での活用方法・連携方法': 'Claude Code での使い方',
  'Claude Code での活用方法': 'Claude Code での使い方',
  'Claude Code での活用': 'Claude Code での使い方',
  'Claude Code での活用・連携方法': 'Claude Code での使い方',
  具体的な使用例: '使用例',
  '導入・設定例': '導入・設定',
};
const kindOf = (label) => {
  const base = label.replace(/[（(][^）)]*[）)]\s*$/, '').trim();
  const r = RULES.find(([, re]) => re.test(base));
  return r ? r[0] : 'section';
};

// 「**ラベル**: 本文」「ラベル: 本文」の先頭からラベルを取り出す。取れなければ null
function takeLabel(el) {
  const first = el.firstChild;
  if (!first) return null;
  if (first.nodeType === 1 && first.tagName === 'STRONG') {
    const label = first.textContent.replace(/[:：]\s*$/, '').trim();
    const next = first.nextSibling;
    const restStarts = !next || (next.nodeType === 3 && (/^\s*[:：]/.test(next.nodeValue) || (!next.nodeValue.trim() && !next.nextSibling)));
    if (!label || label.length > 30 || !restStarts) return null;
    first.remove();
    if (el.firstChild && el.firstChild.nodeType === 3) el.firstChild.nodeValue = el.firstChild.nodeValue.replace(/^\s*[:：]\s*/, '');
    return label;
  }
  if (first.nodeType === 3) {
    const m = first.nodeValue.match(/^\s*([^:：\n]{1,20}?)\s*[:：]\s*/);
    if (!m || /^https?$/i.test(m[1])) return null;
    first.nodeValue = first.nodeValue.slice(m[0].length);
    return m[1].trim();
  }
  return null;
}

// 複数行の「**A**: x\n**B**: y」は 1 つの段落になるので、行頭の <strong> で分ける
function splitParagraph(p) {
  const parts = [];
  let cur = document.createElement('p');
  [...p.childNodes].forEach((n) => {
    if (n.nodeType === 1 && n.tagName === 'STRONG' && cur.childNodes.length) {
      const last = cur.lastChild;
      if (last && last.nodeType === 3 && /\n\s*$/.test(last.nodeValue)) {
        last.nodeValue = last.nodeValue.replace(/\n\s*$/, '');
        parts.push(cur);
        cur = document.createElement('p');
      }
    }
    cur.appendChild(n);
  });
  parts.push(cur);
  return parts;
}

const isInfoTable = (t) => {
  const th = [...t.querySelectorAll('thead th')].map((x) => x.textContent.trim());
  return th.length === 2 && /^項目$/.test(th[0]) && /^内容$/.test(th[1]);
};
const html = (nodes) => nodes.map((n) => (n.nodeType === 1 ? n.outerHTML : esc(n.textContent))).join('');
const textOf = (nodes) => nodes.map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();

function parseScores(text) {
  const out = SCORE_KEYS.map((k) => {
    const m = text.match(new RegExp(k + '\\s*([0-5])'));
    return m ? Number(m[1]) : null;
  });
  // 理由・補足・出典は呼び出し側で HTML のまま残す（restHtml）
  return { values: out, found: out.some((v) => v != null) };
}

function scoresHtml(sc) {
  return `<div class="vx-scores">${SCORE_KEYS.map((k, i) => `<span>${k}</span><span class="bar"><i class="v${sc.values[i] == null ? 0 : sc.values[i]}"></i></span><span class="n">${sc.values[i] == null ? '—' : sc.values[i]}</span>`).join('')}</div>`;
}

// 「URL: a / 公開: b / 著者: c」のような 1 行を表の行に分ける
function metaRows(label, inner) {
  const text = inner.textContent;
  if (!/ \/ [^/]{1,12}[:：]/.test(label + ': ' + text)) return [[label, inner.innerHTML]];
  const rows = [];
  const parts = inner.innerHTML.split(/\s\/\s(?=[^/<>:：]{1,12}[:：])/);
  parts.forEach((p, i) => {
    if (i === 0) rows.push([label, p]);
    else {
      const m = p.match(/^([^:：]{1,12})[:：]\s*([\s\S]*)$/);
      if (m) rows.push([m[1].trim(), m[2]]);
      else rows.push(['', p]);
    }
  });
  return rows;
}

// md: 節の Markdown。戻り値は .vx の HTML
export function autoVisual(md, entry, app) {
  const wrap = document.createElement('div');
  wrap.innerHTML = renderMarkdown(md, entry, app);
  // 1) 段落を分け、ラベル付きのまとまり（blocks）にする
  const blocks = []; // { kind, label, nodes: [] }
  let cur = null;
  const push = (b) => {
    blocks.push(b);
    cur = b;
  };
  [...wrap.childNodes].forEach((n) => {
    if (n.nodeType === 3) {
      if (n.nodeValue.trim() && cur) cur.nodes.push(n);
      return;
    }
    const tag = n.tagName;
    if (tag === 'HR') return;
    if (/^H[1-6]$/.test(tag)) {
      push({ kind: 'heading', level: Number(tag[1]), label: n.textContent.trim(), nodes: [] });
      return;
    }
    if (tag === 'P') {
      splitParagraph(n).forEach((p) => {
        const onlyLabel = p.childNodes.length === 1 && p.firstChild.nodeType === 1 && p.firstChild.tagName === 'STRONG';
        const label = takeLabel(p);
        if (label) {
          const kind = kindOf(label);
          push({ kind, label, nodes: p.textContent.trim() ? [p] : [], owns: onlyLabel || !p.textContent.trim() });
        } else if (cur && cur.owns) cur.nodes.push(p);
        else push({ kind: 'plain', nodes: [p] });
      });
      return;
    }
    if (tag === 'TABLE' && isInfoTable(n)) {
      push({ kind: 'info', nodes: [n] });
      cur = null;
      return;
    }
    if (tag === 'UL' || tag === 'OL') {
      // 箇条書きの各行が「ラベル: 本文」なら、行ごとにまとまりにする
      const lis = [...n.children];
      const labeled = lis.map((li) => {
        const c = li.cloneNode(true);
        const l = takeLabel(c);
        return l ? { l, c } : null;
      });
      if (lis.length && labeled.filter(Boolean).length >= Math.max(1, Math.ceil(lis.length * 0.6)) && !(cur && cur.owns && cur.nodes.length === 0)) {
        lis.forEach((li, i) => {
          const x = labeled[i];
          if (x) {
            const d = document.createElement('div');
            d.className = 'vx-li';
            d.innerHTML = x.c.innerHTML;
            push({ kind: kindOf(x.l), label: x.l, nodes: [d], fromList: true });
          }
          else {
            // ラベルの無い行は、続けて並ぶものを 1 つの箇条書きにまとめる（前のまとまりには入れない）
            if (!cur || cur.kind !== 'plain' || !cur.loose) push({ kind: 'plain', loose: true, nodes: [document.createElement(n.tagName)] });
            cur.nodes[0].appendChild(li.cloneNode(true));
          }
        });
        cur = null;
        return;
      }
    }
    if (cur && (cur.owns || cur.kind === 'heading')) cur.nodes.push(n);
    else push({ kind: 'plain', nodes: [n] });
  });

  // 2) まとまりを種類ごとに組み立てる
  const main = [];
  const rel = [];
  const meta = [];
  const sources = [];
  let info = null;
  let scores = null;
  let plus = null;
  let minus = null;
  blocks.forEach((b) => {
    const body = b.nodes;
    switch (b.kind) {
      case 'skip':
        return;
      case 'info':
        info = b.nodes[0];
        return;
      case 'scores': {
        const sc = parseScores(textOf(body));
        if (sc.found) {
          // 点数以外（理由・補足・出典リンク）は HTML のまま残す
          const box = document.createElement('div');
          box.innerHTML = html(body);
          const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
          const re = new RegExp(`(${SCORE_KEYS.join('|')})\\s*[0-5-]`, 'g');
          for (let t = walker.nextNode(); t; t = walker.nextNode()) t.nodeValue = t.nodeValue.replace(re, '');
          const first = box.firstElementChild && box.firstElementChild.firstChild;
          let rest = box.firstElementChild ? box.firstElementChild.innerHTML : box.innerHTML;
          if (first && first.nodeType === 3) {
            const cleaned = first.nodeValue.replace(/^[\s/／,、—–-]+/, '').replace(/(\s*[/／]\s*)+/g, ' ');
            rest = esc(cleaned) + rest.slice(esc(first.nodeValue).length);
          }
          sc.restHtml = rest.replace(/^\s+|\s+$/g, '');
          scores = sc;
        }
        else main.push(`<h3>${esc(b.label)}</h3>${html(body)}`);
        return;
      }
      case 'sources':
        sources.push(html(body));
        return;
      case 'rel':
        rel.push(`<h3>${esc(b.label)}</h3>${html(body)}`);
        return;
      case 'meta':
        body.forEach((n) => metaRows(b.label, n).forEach((r) => meta.push(r)));
        if (!body.length) meta.push([b.label, '']);
        return;
      case 'plus':
        plus = (plus || '') + listOf(body);
        return;
      case 'minus':
        minus = (minus || '') + listOf(body);
        return;
      case 'danger':
      case 'warn':
        main.push(`<div class="vx-note${b.kind === 'danger' ? ' bad' : ''}"><b>${esc(b.label)}</b>${html(body)}</div>`);
        return;
      case 'instead':
        main.push(`<div class="vx-note info"><b>${esc(b.label)}</b>${html(body)}</div>`);
        return;
      case 'heading': {
        const lv = b.level <= 2 ? 'h2' : b.level === 3 ? 'h3' : 'h4';
        const steps = /手順|ステップ|流れ/.test(b.label);
        main.push(`<${lv}>${esc(b.label)}</${lv}>${steps ? html(body).replace(/^<ol>/, '<ol class="vx-steps">') : html(body)}`);
        return;
      }
      case 'plain':
        main.push(html(body));
        return;
      default: {
        // ラベル付きの節。箇条書き由来（「- 要点: …」）は短いので h3 にしない
        const title = TITLES[b.label] || b.label;
        const inner = html(body).replace(/^<ol>/, /手順|使い方|活用/.test(title) ? '<ol class="vx-steps">' : '<ol>');
        main.push(b.fromList ? `<h3>${esc(title)}</h3>${inner}` : `<h2>${esc(title)}</h2>${inner}`);
      }
    }
  });
  if (plus || minus) {
    main.push(`<h2>良い点と弱い点</h2><div class="vx-pc">${plus ? `<div class="plus"><h3>メリット</h3><ul>${plus}</ul></div>` : ''}${minus ? `<div class="minus"><h3>デメリット・制約</h3><ul>${minus}</ul></div>` : ''}</div>`);
  }

  // 3) 表（基本情報）から「ひと目で」を作る。全文は末尾の基本情報に残す
  let glance = '';
  let infoRows = [];
  if (info) {
    infoRows = [...info.querySelectorAll('tbody tr')].map((tr) => [tr.cells[0] ? tr.cells[0].textContent.trim() : '', tr.cells[1] ? tr.cells[1].innerHTML : '']);
    const pick = [
      ['費用', /料金|ライセンス|価格/],
      ['動く環境', /実行環境|対応OS|動作環境/],
      ['メンテナンス', /メンテナンス/],
    ];
    const cells = pick
      .map(([name, re]) => {
        const r = infoRows.find(([k]) => re.test(k));
        if (!r) return '';
        const t = document.createElement('div');
        t.innerHTML = r[1];
        // 途中で切ると意味が変わるので、短い値だけを全文で出す（長いものは末尾の基本情報で読む）
        const s = t.textContent.replace(/\s+/g, ' ').trim();
        if (!s || s.length > 56) return '';
        return `<div><dt>${esc(name)}</dt><dd>${r[1]}</dd></div>`;
      })
      .filter(Boolean);
    if (cells.length >= 2) glance = `<dl class="vx-glance">${cells.join('')}</dl>`;
  }

  const tail = [];
  if (rel.length) tail.push(`<h2>関係する項目</h2>${rel.join('')}`);
  if (scores) tail.push(`<h2>評価</h2>${scoresHtml(scores)}${scores.restHtml ? `<p class="small">${scores.restHtml}</p>` : ''}`);
  const rows = infoRows.concat(meta);
  if (rows.length || sources.length) {
    tail.push(`<details class="vx-more"${main.length ? '' : ' open'}><summary>基本情報・情報源</summary>
      ${rows.length ? `<table class="vx-tbl kv"><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</tbody></table>` : ''}
      ${sources.length ? `<div class="vx-src"><b class="small muted">情報源</b>${sources.join('')}</div>` : ''}</details>`);
  }
  const out = document.createElement('div');
  out.innerHTML = `${glance}${main.join('')}${tail.join('')}`;
  // 表は横にはみ出してもよいように包む。info 以外の表にも vx-tbl を付ける
  out.querySelectorAll('table').forEach((t) => {
    t.classList.add('vx-tbl');
    if (!t.parentElement.classList.contains('vx-wrap') && !t.classList.contains('kv')) {
      const w = document.createElement('div');
      w.className = 'vx-wrap';
      t.replaceWith(w);
      w.appendChild(t);
    }
  });
  out.querySelectorAll('blockquote').forEach((q) => {
    const d = document.createElement('div');
    d.className = 'vx-note info';
    d.innerHTML = q.innerHTML;
    q.replaceWith(d);
  });
  return out.innerHTML;
}

// メリット等の中身を <li> の並びにする（箇条書きならその項目、段落なら 1 項目）
function listOf(nodes) {
  return nodes
    .map((n) => {
      if (n.tagName === 'UL' || n.tagName === 'OL') return [...n.children].map((li) => `<li>${li.innerHTML}</li>`).join('');
      if (n.tagName === 'LI' || n.tagName === 'DIV') {
        const inner = n.querySelector('ul,ol');
        if (inner && !n.textContent.replace(inner.textContent, '').trim()) return [...inner.children].map((li) => `<li>${li.innerHTML}</li>`).join('');
        return `<li>${n.innerHTML}</li>`;
      }
      return n.textContent.trim() ? `<li>${n.innerHTML}</li>` : '';
    })
    .join('');
}

// ---------- タブの中身 ----------
export function bodyMode(app) {
  return app.prefs.bodyMode === 'raw' ? 'raw' : 'visual';
}

export function tabBody(app, e, sec, ext) {
  const m = app.model;
  if (!sec) return `<p class="small muted">${m.sections.size ? '本文の節が見つかりません（file / anchor を確認してください）。' : '本文を読み込み中です…'}</p>`;
  const mode = bodyMode(app);
  const vs = app.visual;
  const st = vs && vs.ready() ? vs.status(e.id, sec.markdown) : 'none';
  const seg = `<div class="body-bar">
      <div class="seg" role="group" aria-label="本文の表示">
        <button type="button" data-act="body-mode" data-mode="visual" aria-pressed="${mode === 'visual'}">整理して表示</button>
        <button type="button" data-act="body-mode" data-mode="raw" aria-pressed="${mode === 'raw'}">元の文章</button>
      </div>
      <span class="grow"></span>
      <button class="btn sm ghost" type="button" data-act="copy-md">Markdown をコピー</button>
    </div>`;
  if (mode === 'raw') {
    return `${seg}
      ${ext.length ? `<section><h3>出典・外部リンク <small>${ext.length} 件</small></h3><ul class="sources">${ext.slice(0, 12).map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.text || x.url)}</a>${x.label ? ` <span class="small muted">${esc(x.label)}</span>` : ''}</li>`).join('')}</ul></section>` : ''}
      <section><h3>本文 <small>${esc(e.file)} : ${sec.start + 1}–${sec.end} 行</small></h3>
        <div class="body-md">${renderMarkdown(sec.markdown, e, app)}</div></section>`;
  }
  if (st === 'fresh' || (st === 'stale' && app.prefs.bodyStaleOk === e.id)) {
    return `${seg}<p class="body-kind small muted">${st === 'fresh' ? '図解' : '<span style="color:var(--warn)">古い本文から作った図解</span>'}<span class="grow"></span></p>
      <div class="vx-host" data-vx="${esc(e.id)}" aria-busy="true"><p class="small muted">図解を読み込み中…</p></div>`;
  }
  return `${seg}
    ${st === 'stale' ? `<div class="vx-stale small">本文が更新されたため、図解の代わりに自動整形で表示しています。<button class="btn sm ghost" type="button" data-act="body-stale">古い図解を見る</button></div>` : '<p class="body-kind small muted">本文を自動で整理しています（内容は元の文章と同じ）</p>'}
    <div class="vx">${autoVisual(sec.markdown, e, app)}</div>`;
}

// 図解の断片を取得して差し込む（描画後に呼ぶ）
export function hydrateBody(el, app, e, sec) {
  const host = el.querySelector('.vx-host');
  if (!host || !app.visual) return;
  const id = host.dataset.vx;
  app.visual
    .html(id)
    .then((raw) => {
      if (!host.isConnected) return;
      const clean = sanitizeVisual(raw, (x) => Boolean(app.entry(x)));
      const t = document.createElement('div');
      t.innerHTML = clean;
      const art = t.querySelector('.vx') || t;
      art.classList.add('vx');
      splitCodeLines(art);
      art.querySelectorAll('pre').forEach((pre) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn sm copy-code';
        b.textContent = 'コピー';
        pre.appendChild(b);
      });
      host.replaceWith(art);
    })
    .catch(() => {
      if (!host.isConnected) return;
      host.removeAttribute('aria-busy');
      host.innerHTML = `<p class="small muted">図解を読み込めませんでした。自動整形で表示します。</p><div class="vx">${autoVisual(sec.markdown, e, app)}</div>`;
    });
}
