// レイアウト：全体俯瞰（分類ごとの星団）と、選択項目を中心にした放射状 Focus。
// 座標は決定的（同じデータなら同じ配置）。ドメインの項目とは別の配列で持ち、描画側だけが使う。
import { GENRES, genreInfo } from '../kb/genres.js';

// 文字列から決定的な乱数列
export function rng(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 全体俯瞰のレイアウト。entries と model（edges, degree）から nodes / clusters を作る。
export function galaxyLayout(entries, model) {
  const idx = new Map(entries.map((e, i) => [e.id, i]));
  const genreIds = [];
  const counts = new Map();
  entries.forEach((e) => {
    if (!counts.has(e.genre)) genreIds.push(e.genre);
    counts.set(e.genre, (counts.get(e.genre) || 0) + 1);
  });
  const order = GENRES.map((g) => g.id).filter((g) => counts.has(g)).concat(genreIds.filter((g) => !GENRES.some((x) => x.id === g)));

  // 分類間の関係数
  const cross = new Map();
  const key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  model.edges.forEach((e) => {
    const a = entries[idx.get(e.source)].genre;
    const b = entries[idx.get(e.target)].genre;
    if (a !== b) cross.set(key(a, b), (cross.get(key(a, b)) || 0) + (e.inferred ? 1 : 2));
  });
  const link = (a, b) => cross.get(key(a, b)) || 0;

  // 最大の分類を中心に、残りは関係の多い順につないで環状に並べる
  const bySize = order.slice().sort((a, b) => counts.get(b) - counts.get(a));
  const center = bySize[0];
  const ring = [];
  const rest = new Set(bySize.slice(1));
  let cur = [...rest].sort((a, b) => link(center, b) - link(center, a))[0];
  while (cur) {
    ring.push(cur);
    rest.delete(cur);
    const last = cur;
    cur = [...rest].sort((a, b) => link(last, b) - link(last, a) || counts.get(b) - counts.get(a))[0];
  }
  const clusters = new Map();
  const R = 430;
  clusters.set(center, { genre: center, x: 0, y: 0, z: 0, count: counts.get(center) });
  ring.forEach((g, i) => {
    const a = (i / ring.length) * Math.PI * 2 - Math.PI / 2;
    clusters.set(g, {
      genre: g,
      x: Math.cos(a) * R * 1.35,
      y: Math.sin(a) * R * 0.9,
      z: Math.sin(a * 2 + 0.7) * 190,
      count: counts.get(g),
    });
  });
  clusters.forEach((c) => (c.radius = 78 + Math.sqrt(c.count) * 14));

  // 項目：分類の中心のまわりに、中心ほど密な球状分布で置く
  const deg = model.degree;
  const maxDeg = Math.max(1, ...[...deg.values()]);
  const nodes = entries.map((e) => {
    const c = clusters.get(e.genre);
    const r = rng(e.id);
    const u = r();
    const v = r();
    const w = r();
    const th = u * Math.PI * 2;
    const ph = Math.acos(2 * v - 1);
    const d = deg.get(e.id) || 0;
    const rad = c.radius * Math.pow(w, 0.62) * (1 - 0.45 * (d / maxDeg));
    return {
      id: e.id,
      genre: e.genre,
      x: c.x + rad * Math.sin(ph) * Math.cos(th),
      y: c.y + rad * Math.sin(ph) * Math.sin(th) * 0.92,
      z: c.z + rad * Math.cos(ph) * 0.8,
      vx: 0, vy: 0, vz: 0,
    };
  });

  // 軽い力学調整：関係は引き寄せ、同じ分類内は反発、分類の中心へ緩く戻す。最後は止める。
  const edgeIdx = model.edges.map((e) => [idx.get(e.source), idx.get(e.target), e.inferred ? 0.004 : 0.008]);
  const members = new Map();
  nodes.forEach((n, i) => {
    if (!members.has(n.genre)) members.set(n.genre, []);
    members.get(n.genre).push(i);
  });
  for (let it = 0; it < 90; it++) {
    const cool = 1 - it / 90;
    edgeIdx.forEach(([a, b, k]) => {
      const A = nodes[a];
      const B = nodes[b];
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const dz = B.z - A.z;
      const sameCluster = A.genre === B.genre;
      const f = k * (sameCluster ? 1 : 0.25) * cool;
      A.vx += dx * f; A.vy += dy * f; A.vz += dz * f;
      B.vx -= dx * f; B.vy -= dy * f; B.vz -= dz * f;
    });
    members.forEach((list) => {
      for (let p = 0; p < list.length; p++) {
        const A = nodes[list[p]];
        for (let q = p + 1; q < list.length; q++) {
          const B = nodes[list[q]];
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const dz = B.z - A.z;
          const d2 = dx * dx + dy * dy + dz * dz + 1;
          if (d2 > 3600) continue;
          const f = (120 / d2) * cool;
          A.vx -= dx * f; A.vy -= dy * f; A.vz -= dz * f;
          B.vx += dx * f; B.vy += dy * f; B.vz += dz * f;
        }
      }
    });
    nodes.forEach((n) => {
      const c = clusters.get(n.genre);
      n.vx += (c.x - n.x) * 0.006;
      n.vy += (c.y - n.y) * 0.006;
      n.vz += (c.z - n.z) * 0.006;
      n.x += n.vx; n.y += n.vy; n.z += n.vz;
      n.vx *= 0.55; n.vy *= 0.55; n.vz *= 0.55;
    });
  }
  // 分類の重心をラベル位置にする
  clusters.forEach((c) => {
    const list = members.get(c.genre) || [];
    let x = 0, y = 0, z = 0;
    list.forEach((i) => { x += nodes[i].x; y += nodes[i].y; z += nodes[i].z; });
    const n = Math.max(1, list.length);
    c.cx = x / n; c.cy = y / n; c.cz = z / n;
    c.name = genreInfo(c.genre).short;
  });
  nodes.forEach((n) => { delete n.vx; delete n.vy; delete n.vz; });
  return { nodes, clusters: [...clusters.values()], index: idx };
}

// Focus：選択項目を原点に、直接の関係を放射状（やや球面）に、2 ホップはその外側の扇に、
// 無関係な項目は元の方向を保ったまま遠景の殻へ押し出す。
export function focusLayout(galaxy, centerId, rels, opts) {
  const o = Object.assign({ limit: 30, hop: 1, second: null }, opts || {});
  const ci = galaxy.index.get(centerId);
  const C = galaxy.nodes[ci];
  const pos = new Map();
  pos.set(centerId, { x: 0, y: 0, z: 0, role: 'center' });
  const first = rels.slice(0, o.limit);
  const n = first.length;
  const R1 = n <= 6 ? 250 : n <= 14 ? 290 : 330;
  const r = rng(centerId);
  const rot = r() * Math.PI * 2;
  first.forEach((rel, i) => {
    const a = rot + (i / Math.max(1, n)) * Math.PI * 2;
    const ring = n > 16 && i % 2 ? 0.72 : 1; // 多いときは 2 段にする
    const rad = R1 * ring * (rel.explicit ? 0.94 : 1.06);
    pos.set(rel.other, {
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad * 0.88,
      z: Math.sin(a * 3 + rot) * 70 + (r() - 0.5) * 50,
      role: 'first',
      angle: a,
    });
  });
  if (o.hop === 2 && o.second) {
    first.forEach((rel) => {
      const p = pos.get(rel.other);
      const kids = (o.second.get(rel.other) || []).filter((k) => !pos.has(k)).slice(0, 6);
      kids.forEach((k, j) => {
        const spread = 0.9;
        const a = p.angle + (kids.length > 1 ? (j / (kids.length - 1) - 0.5) * spread : 0);
        const d = 95 + (j % 2) * 30;
        pos.set(k, {
          x: p.x + Math.cos(a) * d,
          y: p.y + Math.sin(a) * d * 0.88,
          z: p.z + (r() - 0.5) * 80,
          role: 'second',
          parent: rel.other,
        });
      });
    });
  }
  galaxy.nodes.forEach((nd) => {
    if (pos.has(nd.id)) return;
    // 元の方向（画面平面）を保ったまま、周囲に広がる星として置く
    let dx = nd.x - C.x;
    let dy = nd.y - C.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const rr = rng(nd.id + '#bg');
    const a = Math.atan2(dy / len, dx / len) + (rr() - 0.5) * 0.5;
    const rad = R1 * (0.7 + 2.5 * Math.pow(rr(), 0.75));
    pos.set(nd.id, { x: Math.cos(a) * rad * 1.3, y: Math.sin(a) * rad * 0.95, z: R1 * (-0.4 + 2.4 * rr()), role: 'bg' });
  });
  return { positions: pos, R1 };
}
