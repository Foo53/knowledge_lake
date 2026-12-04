// 語句・タグ検索（P0）。NFKC・小文字化した文字列の部分一致で、一致理由と順位を返す。
// 空白区切りの語はすべて含む（AND）。本文が読み込み済みなら本文一致も理由に加える。
import { normText } from './core.js';

const FIELDS = [
  ['title', 'タイトル', 10],
  ['id', 'ID', 8],
  ['tags', 'タグ', 6],
  ['oneLine', '概要', 4],
  ['type', '種別', 2],
];

export function searchEntries(entries, query, opts) {
  const words = normText(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const bodies = (opts && opts.bodies) || null; // Map(id -> 正規化済み本文)
  const out = [];
  for (const e of entries) {
    let score = 0;
    const reasons = new Set();
    let ok = true;
    for (const w of words) {
      let hit = false;
      for (const [f, label, weight] of FIELDS) {
        const hay = e._hay[f];
        const at = hay.indexOf(w);
        if (at < 0) continue;
        hit = true;
        reasons.add(label);
        score += weight * (at === 0 ? 1.5 : 1) * (hay === w ? 2 : 1);
      }
      if (!hit && f(e.tags, w)) {
        hit = true;
        reasons.add('タグ');
        score += 5;
      }
      if (!hit && bodies) {
        const b = bodies.get(e.id);
        if (b && b.indexOf(w) >= 0) {
          hit = true;
          reasons.add('本文');
          score += 1;
        }
      }
      if (!hit) {
        ok = false;
        break;
      }
    }
    if (ok) out.push({ entry: e, score: score + (e.scores[0] || 0) * 0.05, reasons: [...reasons] });
  }
  out.sort((a, b) => b.score - a.score || (a.entry.title < b.entry.title ? -1 : 1));
  return out;
}

// タグはハイフン区切りの語でも一致させる（"token saving" → token-saving）
function f(tags, w) {
  const ww = w.replace(/ /g, '-');
  return tags.some((t) => t === ww);
}
