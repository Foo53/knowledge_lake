// 項目の本文（Markdown の節）から、詳細パネルの冒頭に出す「要点」を取り出す（純粋関数）。
// 本文の書き方は分類によって違う（表＋太字見出し／「- 要点:」形式の箇条書き／アンチパターンの「- 対策:」など）ので、
// ラベルの候補を並べて、見つかったものを決まった順に返す。見つからなければ空配列。
import { parseHeadings } from './core.js';

// [表示ラベル, 本文側のラベル（正規表現）]。上から順に優先。
const POINTS = [
  ['使い方', /^Claude Code での活用(方法)?(・連携方法)?$/],
  ['できること', /^(要点|できること|主な機能|内容)$/],
  ['使用例', /^(具体的な使用例|使用例|事例)$/],
  ['症状', /^症状$/],
  ['対策', /^(対策|改善|代わりに|実践)$/],
  ['学び', /^(教訓|学び)$/],
  ['根拠', /^根拠$/],
];
const INSTALL = /^(導入|導入・設定例|インストール)$/;
const CAUTION = /^(注意|セキュリティ|セキュリティ上の注意|デメリット|デメリット・制約|制約)$/;

const clean = (s) => s.replace(/\*\*/g, '').replace(/^【独自考察】/, '').trim();
// 「要点（論文の主張）」のような括弧書きは外して照合する
const base = (label) => label.replace(/[（(][^）)]*[）)]\s*$/, '').trim();

// 「- ラベル: 本文」「- **ラベル**: 本文」「**ラベル**: 本文」の 1 行。本文が空なら text は ''
function inlineLabel(line) {
  const m = line.match(/^\s*(?:[-*]\s+)?\*{0,2}([^*:：|`]{1,30}?)\*{0,2}\s*[:：]\s*(.*)$/);
  return m ? { label: base(m[1].trim()), text: m[2].trim() } : null;
}
// 「**ラベル**」だけの行（次の箇条書きが中身）
function blockLabel(line) {
  const m = line.match(/^\s*\*\*([^*]{1,30})\*\*\s*$/);
  return m ? base(m[1].trim()) : null;
}
// i 行目の後ろに続く箇条書き（番号付きも可）を最大 2 つ。nested なら i 行目より深く字下げされた行だけ
function bulletsAfter(lines, i, nested) {
  const ind = (l) => l.match(/^\s*/)[0].length;
  const base = ind(lines[i]);
  const items = [];
  for (let j = i + 1; j < lines.length && items.length < 2; j++) {
    const l = lines[j];
    if (!l.trim()) {
      if (items.length) break;
      continue;
    }
    const m = l.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);
    if (!m || (nested && ind(l) <= base)) break;
    items.push(m[1].trim());
  }
  return items.join(' ／ ');
}

// md: 節の Markdown。戻り値: { points: [{label, text}], install, caution, url }
export function digest(md) {
  const lines = String(md || '').split(/\r?\n/);
  const found = new Map();
  let install = '';
  let caution = '';
  let url = '';
  const put = (label, text) => {
    const t = clean(text);
    if (!t) return;
    const hit = POINTS.find(([, re]) => re.test(label));
    if (hit && !found.has(hit[0])) found.set(hit[0], t);
    else if (INSTALL.test(label) && !install && !/^```/.test(t)) install = t;
    else if (CAUTION.test(label) && !caution) caution = t;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!url) {
      const u = line.match(/^\s*(?:[-*]\s+URL\s*[:：]|\|\s*URL\s*\|)\s*(https?:\/\/[^\s|)<>]+)/i);
      if (u) url = u[1].replace(/[.,、。]+$/, '');
    }
    const b = blockLabel(line);
    if (b) {
      put(b, bulletsAfter(lines, i));
      continue;
    }
    const il = inlineLabel(line);
    if (il && il.label !== 'URL' && il.label !== '一言説明') put(il.label, il.text || bulletsAfter(lines, i, true));
  }
  const points = POINTS.map(([k]) => k).filter((k) => found.has(k)).map((k) => ({ label: k, text: found.get(k) }));
  if (!points.length) {
    // 決まったラベルが無い本文は、メタ情報以外の最初の段落・箇条書きを「概要」にする
    const META = /^(評価|URL|情報源|出典|調査日|理由|関連|類似|検証状況|料金|スター数|ライセンス|他ジャンルの関連項目)/;
    for (const line of lines) {
      const t = line.trim();
      if (!t || /^(#|<!--|\||```|>|---)/.test(t)) continue;
      const il = inlineLabel(t);
      if (il && (META.test(il.label) || il.label === '一言説明')) continue;
      if (blockLabel(t)) continue;
      const text = clean(t.replace(/^(?:[-*]|\d+\.)\s+/, ''));
      if (text.length >= 12) {
        points.push({ label: '概要', text });
        break;
      }
    }
  }
  return { points: points.slice(0, 3), install, caution, url };
}

// ワークフロー：節の Markdown から手順を取り出す。「手順」見出しの番号付きリスト → 番号付き見出し → 見出し順 の順に探す。
export function extractSteps(md) {
  const { lines, heads } = parseHeadings(md);
  const h = heads.find((x) => x.level >= 2 && /^(.*の)?手順/.test(x.title));
  if (h) {
    const items = [];
    for (let i = h.line + 1; i < h.end; i++) {
      const m = lines[i].match(/^(\d+)\.\s+(.*)$/);
      if (m) items.push(m[2]);
    }
    if (items.length) return { kind: '「手順」節の番号付きリスト', items };
  }
  const numbered = heads.filter((x) => x.level === 2 && /^\d+\.|^段階\s*\d/.test(x.title));
  if (numbered.length >= 2) return { kind: '番号付きの見出し', items: numbered.map((x) => x.title.replace(/^\d+\.\s*/, '')) };
  const h2 = heads.filter((x) => x.level === 2);
  if (h2.length) return { kind: '見出しの記載順（工程の依存は未記載）', items: h2.map((x) => x.title) };
  return { kind: '', items: [] };
}
