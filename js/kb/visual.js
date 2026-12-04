// 本文の図解（データリポジトリの visual/）。
//   visual/index.json … { version, items: { <id>: { src: <本文の節のハッシュ>, made: 'YYYY-MM-DD' } } }
//   visual/<id>.html  … <article class="vx" data-id data-src> で始まる HTML 断片（CSS・スクリプトは含めない）
// 図解は「どの本文から作ったか」をハッシュで持つ。本文が変わったら古い図解として扱い、自動整形の表示に戻す。
import DOMPurify from '../../vendor/purify.es.mjs';
import { hashText } from './repository.js';

export const VISUAL_DIR = 'visual';
export const sourceHash = (md) => hashText(String(md || ''));

// 図解の HTML で使ってよいもの。スクリプト・外部読み込み・フォーム・style 属性は使えない
const PURIFY = {
  USE_PROFILES: { html: true, svg: true },
  FORBID_TAGS: ['style', 'script', 'img', 'image', 'foreignObject', 'use', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'video', 'audio', 'animate', 'set', 'animateMotion', 'animateTransform', 'link', 'meta'],
  FORBID_ATTR: ['style', 'srcset', 'xlink:href'],
  ALLOW_DATA_ATTR: true,
};
// url(#x) や aria-labelledby で ID を参照する属性
const REF_ATTRS = ['marker-start', 'marker-mid', 'marker-end', 'fill', 'stroke', 'clip-path', 'mask', 'filter'];

// 断片を安全な HTML にする。exists(id) は data-sel の行き先が実在するかを返す
export function sanitizeVisual(html, exists) {
  const clean = DOMPurify.sanitize(String(html || ''), PURIFY);
  const t = document.createElement('template');
  t.innerHTML = clean;
  const root = t.content;
  // ID は詳細パネルの外と衝突しないように接頭辞を付け、参照も合わせる
  const ids = new Set();
  root.querySelectorAll('[id]').forEach((el) => {
    ids.add(el.id);
    el.id = 'vx-' + el.id;
  });
  const fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#vx-${id})` : 'none'));
  root.querySelectorAll('*').forEach((el) => {
    REF_ATTRS.forEach((a) => {
      const v = el.getAttribute(a);
      if (v && v.indexOf('url(') >= 0) el.setAttribute(a, fix(v));
    });
    ['aria-labelledby', 'aria-describedby'].forEach((a) => {
      const v = el.getAttribute(a);
      if (v) el.setAttribute(a, v.split(/\s+/).filter((x) => ids.has(x)).map((x) => 'vx-' + x).join(' '));
    });
  });
  // リンク：外部は新しいタブ、項目へのリンク（data-sel）はアプリ内の選択、それ以外は文字だけにする
  root.querySelectorAll('a').forEach((a) => {
    const sel = a.getAttribute('data-sel');
    const href = a.getAttribute('href') || '';
    if (sel) {
      if (exists && !exists(sel)) {
        const span = document.createElement('span');
        span.className = 'unresolved';
        span.title = `データに無い項目（${sel}）`;
        span.textContent = a.textContent;
        a.replaceWith(span);
        return;
      }
      a.setAttribute('href', '#');
      a.removeAttribute('target');
      if (!a.getAttribute('title')) a.setAttribute('title', 'この項目を選択');
    } else if (/^https?:\/\//i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else {
      const span = document.createElement('span');
      span.textContent = a.textContent;
      a.replaceWith(span);
    }
  });
  const box = document.createElement('div');
  box.appendChild(root);
  return box.innerHTML;
}

// backend: { getText(path) }。図解の一覧は最初に 1 回だけ取り、断片は開いたときに取る
export function createVisualStore(backend, dir = VISUAL_DIR) {
  let manifest = null;
  let pending = null;
  const cache = new Map();
  return {
    ready: () => manifest !== null,
    load() {
      if (manifest) return Promise.resolve(manifest);
      if (!pending) {
        pending = backend
          .getText(`${dir}/index.json`)
          .then((t) => {
            const m = JSON.parse(t);
            return m && typeof m.items === 'object' && m.items ? m : { items: {} };
          })
          .catch(() => ({ items: {} }))
          .then((m) => (manifest = m));
      }
      return pending;
    },
    count: () => (manifest ? Object.keys(manifest.items).length : 0),
    info: (id) => (manifest && Object.prototype.hasOwnProperty.call(manifest.items, id) ? manifest.items[id] : null),
    // 'fresh'（今の本文から作った図解）/ 'stale'（本文が変わった）/ 'none'
    status(id, md) {
      const i = this.info(id);
      if (!i) return 'none';
      return i.src === sourceHash(md) ? 'fresh' : 'stale';
    },
    async html(id) {
      if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(id)) throw new Error('図解の ID が不正です');
      if (cache.has(id)) return cache.get(id);
      const p = backend.getText(`${dir}/${id}.html`);
      cache.set(id, p);
      p.catch(() => cache.delete(id));
      return p;
    },
  };
}
