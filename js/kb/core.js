// Knowledge core：index.json の検証・正規化、Markdown の節抽出、明示リンクと推定関係の構築、集計。
// UI に依存しない純粋関数だけを置く（Node v14 からもテストできるように新しい構文は使わない）。
import { genreInfo, MATURITY_ORDER, VERIFIED_ORDER } from './genres.js';

// ---------- 文字の正規化 ----------
export function normText(s) {
  return String(s == null ? '' : s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// build-index.mjs と同じ GitHub 風の見出しアンカー
export function slugify(text) {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

// ---------- index.json の検証・正規化 ----------
// 異常な行は隔離して issues に記録する（黙って上書き・捨てない）。
export function normalizeIndex(raw) {
  const issues = [];
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) {
    throw new Error('index.json の形式が想定と違います（entries 配列がありません）');
  }
  const entries = [];
  const byId = new Map();
  const quarantined = [];
  raw.entries.forEach((e, i) => {
    if (!e || typeof e !== 'object') {
      quarantined.push({ index: i, reason: 'オブジェクトではない' });
      return;
    }
    const id = typeof e.id === 'string' ? e.id.trim() : '';
    if (!id) {
      quarantined.push({ index: i, reason: 'id が空', title: e.title });
      return;
    }
    if (byId.has(id)) {
      quarantined.push({ index: i, reason: `id が重複（${id}）`, title: e.title });
      return;
    }
    const scores = Array.isArray(e.scores) && e.scores.length === 6
      ? e.scores.map((v) => (typeof v === 'number' && v >= 1 && v <= 5 ? v : null))
      : [null, null, null, null, null, null];
    if (!(Array.isArray(e.scores) && e.scores.length === 6)) issues.push(`${id}: 評価が 6 項目ではありません`);
    const tags = [];
    const seen = new Set();
    (Array.isArray(e.tags) ? e.tags : []).forEach((t) => {
      const n = normText(t);
      if (n && !seen.has(n)) {
        seen.add(n);
        tags.push(n);
      }
    });
    const entry = {
      id,
      title: str(e.title) || id,
      oneLine: str(e.oneLine),
      file: safeRelPath(str(e.file)),
      anchor: str(e.anchor),
      genre: str(e.genre) || 'unknown',
      type: str(e.type),
      types: str(e.type).split('/').map((s) => s.trim()).filter(Boolean),
      maturity: str(e.maturity) || '不明',
      scores,
      tags,
      verified: str(e.verified) || '未確認',
      updated: str(e.updated),
      added: str(e.added), // 新しく加わった日（build-index.mjs が付ける。以前からある項目には無い）
    };
    if (e.file && !entry.file) issues.push(`${id}: file のパスが不正なため無視しました`);
    entry._hay = {
      title: normText(entry.title),
      oneLine: normText(entry.oneLine),
      id: entry.id.toLowerCase(),
      tags: entry.tags.join(' '),
      type: normText(entry.type),
    };
    entries.push(entry);
    byId.set(id, entry);
  });
  return { generatedAt: str(raw.generatedAt), entries, byId, quarantined, issues };
}

function str(v) {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
}

// ベースディレクトリの外を指すパスは受け付けない
export function safeRelPath(p) {
  if (!p) return '';
  const parts = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return '';
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

export function joinRel(baseFile, rel) {
  const dir = baseFile.split('/').slice(0, -1).join('/');
  return safeRelPath((dir ? dir + '/' : '') + rel);
}

// ---------- Markdown の見出しと節 ----------
// build-index.mjs と同じ規則で見出しの slug を数え、各見出しの行範囲を返す。
export function parseHeadings(text) {
  const lines = text.split(/\r?\n/);
  const heads = [];
  const count = {};
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (!h) continue;
    const title = h[2].trim();
    let slug = slugify(title);
    if (count[slug] !== undefined) {
      count[slug] += 1;
      slug = slug + '-' + count[slug];
    } else count[slug] = 0;
    heads.push({ line: i, level: h[1].length, title, slug });
  }
  // 節の終わり：同じか上位レベルの次の見出し、または区切り線 --- の直前
  heads.forEach((h, k) => {
    let end = lines.length;
    for (let m = k + 1; m < heads.length; m++) {
      if (heads[m].level <= h.level) {
        end = heads[m].line;
        break;
      }
    }
    h.end = end;
  });
  return { lines, heads };
}

// ファイル内の項目の節を取り出す。entriesOfFile: そのファイルの項目一覧
export function extractSections(text, entriesOfFile) {
  const { lines, heads } = parseHeadings(text);
  const bySlug = new Map(heads.map((h) => [h.slug, h]));
  const out = new Map();
  for (const e of entriesOfFile) {
    const h = bySlug.get(e.anchor);
    if (!h) continue;
    // ファイルに項目が 1 つだけなら、その後ろの内容（項目見出しより上位の「## 手順」など）もすべてその項目の本文
    let end = entriesOfFile.length === 1 ? lines.length : h.end;
    // 末尾の区切り線と空行は落とす
    while (end > h.line + 1 && /^\s*(---+)?\s*$/.test(lines[end - 1])) end--;
    out.set(e.id, { start: h.line, end, markdown: lines.slice(h.line, end).join('\n') });
  }
  return { lines, heads, sections: out };
}

// ---------- 明示リンク ----------
const LINK_RE = /\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;

// 行頭の太字ラベル（**類似・代替**: など）から関係の種類を決める。曖昧なら reference。
export function kindFromLabel(label) {
  if (!label) return 'reference';
  if (/類似|代替|競合|比較/.test(label)) return 'alternative';
  if (/組み合わせ|連携|併用|補完/.test(label)) return 'complement';
  return 'reference';
}

function stripInline(s) {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// 項目の節から、他の項目への明示リンクを集める。
// resolve(file, anchor) -> { id, method } | null
export function extractLinks(entry, section, resolve) {
  const found = [];
  const unresolved = [];
  const external = [];
  const lines = section.markdown.split(/\r?\n/);
  let inFence = false;
  let label = '';
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#{1,6}\s/.test(raw) && i > 0) label = raw.replace(/^#+\s*/, '');
    const lm = raw.match(/^\s*[-*]?\s*\*\*([^*]+)\*\*\s*[:：]/);
    if (lm) label = lm[1];
    else if (/^\s*$/.test(raw)) label = '';
    const line = raw.replace(/`[^`]*`/g, '');
    LINK_RE.lastIndex = 0;
    let m;
    while ((m = LINK_RE.exec(line))) {
      const text = m[1];
      const href = m[2];
      if (/^https?:\/\//i.test(href)) {
        external.push({ text: stripInline(text), url: href, line: section.start + i + 1, label });
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue; // mailto: 等は対象外
      const hashAt = href.indexOf('#');
      const pathPart = hashAt >= 0 ? href.slice(0, hashAt) : href;
      let anchor = hashAt >= 0 ? href.slice(hashAt + 1) : '';
      try {
        anchor = decodeURIComponent(anchor);
      } catch (e) {
        /* そのまま */
      }
      const file = pathPart ? joinRel(entry.file, decodeSafe(pathPart)) : entry.file;
      if (!file) {
        unresolved.push({ href, line: section.start + i + 1, reason: 'パスが範囲外' });
        continue;
      }
      const r = resolve(file, anchor);
      if (!r) {
        unresolved.push({ href, line: section.start + i + 1, reason: '対応する項目がない' });
        continue;
      }
      if (r.id === entry.id) continue; // 自分自身
      found.push({
        target: r.id,
        kind: kindFromLabel(label),
        method: r.method,
        text: stripInline(raw).slice(0, 220),
        label,
        line: section.start + i + 1,
        href,
      });
    }
  }
  return { found, unresolved, external };
}

function decodeSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
}

// ファイル→見出し→項目の解決表を作る。
// fileInfo: Map(file -> { heads, entryIds:[{id, start, end}] })
export function makeResolver(fileInfo) {
  return function resolve(file, anchor) {
    const info = fileInfo.get(file);
    if (!info) return null;
    if (!anchor) {
      // ファイル全体へのリンク：項目が 1 つだけのファイルなら確定、それ以外は未解決
      return info.entries.length === 1 ? { id: info.entries[0].id, method: 'file-single-entry' } : null;
    }
    const direct = info.entries.find((x) => x.anchor === anchor);
    if (direct) return { id: direct.id, method: 'anchor' };
    const h = info.heads.find((x) => x.slug === anchor);
    if (!h) return null;
    // 項目の節の中にある小見出しなら、その項目に属する
    const owner = info.entries.find((x) => h.line > x.start && h.line < x.end);
    return owner ? { id: owner.id, method: 'anchor-in-section' } : null;
  };
}

// ---------- 関係（エッジ） ----------
// 明示リンク：同じ組・同じ向きの複数リンクは 1 本にまとめ、根拠を全部残す。
export function buildExplicitEdges(linksById) {
  const map = new Map();
  for (const [source, links] of linksById) {
    for (const l of links) {
      const key = `${source}\u0000${l.target}`;
      let e = map.get(key);
      if (!e) {
        e = { id: `ref:${source}->${l.target}`, source, target: l.target, kind: l.kind, inferred: false, directed: true, weight: 1, evidence: [] };
        map.set(key, e);
      }
      // より具体的な種類（代替・補完）があればそれを採る
      if (e.kind === 'reference' && l.kind !== 'reference') e.kind = l.kind;
      e.evidence.push({ method: `markdown-link:${l.method}`, line: l.line, text: l.text, label: l.label, href: l.href });
    }
  }
  return [...map.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

// 推定：共有タグの idf 重み付き Jaccard（GRAPH_ENGINE.md §2）
export function buildTagEdges(entries, opts) {
  const o = Object.assign({ minShared: 2, threshold: 0.2, topK: 5, frequentRatio: 0.2, maxDegree: 12 }, opts || {});
  const N = entries.length;
  const df = new Map();
  entries.forEach((e) => e.tags.forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const ignored = new Set([...df].filter(([, n]) => n / N >= o.frequentRatio).map(([t]) => t));
  const idf = new Map([...df].map(([t, n]) => [t, Math.log((N + 1) / (n + 1)) + 1]));
  const inv = new Map();
  entries.forEach((e, i) => e.tags.forEach((t) => {
    if (ignored.has(t)) return;
    if (!inv.has(t)) inv.set(t, []);
    inv.get(t).push(i);
  }));
  const tagSet = entries.map((e) => new Set(e.tags.filter((t) => !ignored.has(t))));
  const sumIdf = (set) => {
    let s = 0;
    set.forEach((t) => (s += idf.get(t)));
    return s;
  };
  const best = entries.map(() => []);
  entries.forEach((e, i) => {
    const cand = new Map();
    tagSet[i].forEach((t) => inv.get(t).forEach((j) => j !== i && cand.set(j, (cand.get(j) || 0) + 1)));
    const scored = [];
    cand.forEach((n, j) => {
      if (n < o.minShared) return;
      const shared = [...tagSet[i]].filter((t) => tagSet[j].has(t));
      const inter = shared.reduce((s, t) => s + idf.get(t), 0);
      const union = sumIdf(tagSet[i]) + sumIdf(tagSet[j]) - inter;
      const w = union > 0 ? inter / union : 0;
      if (w >= o.threshold) scored.push({ j, w, shared });
    });
    scored.sort((a, b) => b.w - a.w || (entries[a.j].id < entries[b.j].id ? -1 : 1));
    best[i] = scored.slice(0, o.topK);
  });
  // 両方向で選ばれた組を優先し、片方向だけの組は後ろに回して次数上限で切る
  const pairs = new Map();
  best.forEach((list, i) => list.forEach((c) => {
    const a = Math.min(i, c.j);
    const b = Math.max(i, c.j);
    const key = a + ':' + b;
    const p = pairs.get(key);
    if (p) p.mutual = true;
    else pairs.set(key, { a, b, w: c.w, shared: c.shared, mutual: false });
  }));
  const list = [...pairs.values()].sort((x, y) => (y.mutual - x.mutual) || (y.w - x.w) || (x.a - y.a) || (x.b - y.b));
  const deg = new Map();
  const edges = [];
  for (const p of list) {
    const da = deg.get(p.a) || 0;
    const db = deg.get(p.b) || 0;
    if (da >= o.maxDegree || db >= o.maxDegree) continue;
    deg.set(p.a, da + 1);
    deg.set(p.b, db + 1);
    const s = entries[p.a].id;
    const t = entries[p.b].id;
    const [x, y] = s < t ? [s, t] : [t, s];
    edges.push({
      id: `tag:${x}~${y}`, source: x, target: y, kind: 'tag_similarity', inferred: true, directed: false,
      weight: Math.round(p.w * 1000) / 1000,
      evidence: [{ method: 'idf-weighted-jaccard', sharedTags: p.shared.slice().sort(), mutual: p.mutual }],
    });
  }
  edges.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { edges, ignoredTags: [...ignored].sort(), params: o };
}

// 隣接表：id -> [{ edge, other, dir: 'out'|'in'|'both' }]
export function buildAdjacency(edges) {
  const adj = new Map();
  const add = (id, item) => {
    if (!adj.has(id)) adj.set(id, []);
    adj.get(id).push(item);
  };
  edges.forEach((e) => {
    add(e.source, { edge: e, other: e.target, dir: e.directed ? 'out' : 'both' });
    add(e.target, { edge: e, other: e.source, dir: e.directed ? 'in' : 'both' });
  });
  return adj;
}

// 1 項目の関係を相手ごとにまとめる（明示を優先、同じ相手の推定は根拠として併記）
export function relationsOf(id, adj) {
  const byOther = new Map();
  (adj.get(id) || []).forEach((r) => {
    let g = byOther.get(r.other);
    if (!g) {
      g = { other: r.other, items: [], explicit: false, weight: 0 };
      byOther.set(r.other, g);
    }
    g.items.push(r);
    if (!r.edge.inferred) g.explicit = true;
    g.weight = Math.max(g.weight, r.edge.inferred ? r.edge.weight : 1 + r.edge.evidence.length * 0.1);
  });
  return [...byOther.values()].sort((a, b) => (b.explicit - a.explicit) || (b.weight - a.weight) || (a.other < b.other ? -1 : 1));
}

// ---------- 集計 ----------
export function countBy(entries, fn) {
  const m = new Map();
  entries.forEach((e) => {
    const keys = [].concat(fn(e));
    keys.forEach((k) => m.set(k, (m.get(k) || 0) + 1));
  });
  return m;
}

export function stats(entries) {
  const ordered = (m, order) => {
    const out = order.filter((k) => m.has(k)).map((k) => [k, m.get(k)]);
    m.forEach((v, k) => order.indexOf(k) < 0 && out.push([k, v]));
    return out;
  };
  const scoreDist = [0, 1, 2, 3, 4, 5].map((i) => {
    const d = [0, 0, 0, 0, 0];
    let missing = 0;
    entries.forEach((e) => (e.scores[i] == null ? missing++ : d[e.scores[i] - 1]++));
    return { dist: d, missing };
  });
  return {
    total: entries.length,
    genres: countBy(entries, (e) => e.genre),
    verified: ordered(countBy(entries, (e) => e.verified), VERIFIED_ORDER),
    maturity: ordered(countBy(entries, (e) => e.maturity), MATURITY_ORDER),
    types: [...countBy(entries, (e) => e.types)].sort((a, b) => b[1] - a[1]),
    tags: [...countBy(entries, (e) => e.tags)].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
    updated: [...countBy(entries, (e) => e.updated || '不明')].sort((a, b) => (a[0] < b[0] ? 1 : -1)),
    scoreDist,
  };
}

export { genreInfo };
