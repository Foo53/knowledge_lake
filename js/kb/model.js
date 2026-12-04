// 正規化済みの索引と Markdown 本文から、関係・本文・出典を組み立てる（純粋関数）。
import { extractSections, extractLinks, makeResolver, buildExplicitEdges, buildTagEdges, buildAdjacency } from './core.js';

// 索引だけで作れる部分（本文の読み込み前に表示を始めるため）
export function baseModel(index, tagOpts) {
  const tag = buildTagEdges(index.entries, tagOpts);
  return finish(index, { explicit: [], tag, sections: new Map(), external: new Map(), unresolved: [], filesLoaded: 0, filesTotal: filesOf(index).length });
}

export function filesOf(index) {
  const s = new Set();
  index.entries.forEach((e) => e.file && s.add(e.file));
  return [...s].sort();
}

// texts: Map(file -> markdown text)。読めなかったファイルは texts に無い。
export function fullModel(index, texts, tagOpts) {
  const byFile = new Map();
  index.entries.forEach((e) => {
    if (!e.file) return;
    if (!byFile.has(e.file)) byFile.set(e.file, []);
    byFile.get(e.file).push(e);
  });
  const fileInfo = new Map();
  const sections = new Map();
  const missingAnchors = [];
  for (const [file, list] of byFile) {
    const text = texts.get(file);
    if (text == null) continue;
    const { heads, sections: secs } = extractSections(text, list);
    const entriesInfo = [];
    list.forEach((e) => {
      const s = secs.get(e.id);
      if (!s) {
        missingAnchors.push(e.id);
        return;
      }
      sections.set(e.id, s);
      entriesInfo.push({ id: e.id, anchor: e.anchor, start: s.start, end: s.end });
    });
    fileInfo.set(file, { heads, entries: entriesInfo });
  }
  const resolve = makeResolver(fileInfo);
  const linksById = new Map();
  const external = new Map();
  const unresolved = [];
  index.entries.forEach((e) => {
    const s = sections.get(e.id);
    if (!s) return;
    const r = extractLinks(e, s, resolve);
    linksById.set(e.id, r.found);
    external.set(e.id, r.external);
    r.unresolved.forEach((u) => unresolved.push(Object.assign({ from: e.id }, u)));
  });
  const explicit = buildExplicitEdges(linksById);
  const tag = buildTagEdges(index.entries, tagOpts);
  return finish(index, {
    explicit, tag, sections, external, unresolved, missingAnchors,
    filesLoaded: fileInfo.size, filesTotal: byFile.size,
  });
}

function finish(index, m) {
  const edges = m.explicit.concat(m.tag.edges);
  const adj = buildAdjacency(edges);
  const degree = new Map();
  index.entries.forEach((e) => degree.set(e.id, 0));
  adj.forEach((list, id) => degree.set(id, new Set(list.map((x) => x.other)).size));
  return Object.assign(m, { index, edges, adj, degree });
}
