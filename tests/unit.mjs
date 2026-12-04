// Knowledge core の単体テスト（Node v14 で実行）。
//   node tests/unit.mjs                 … 合成データでのテスト
//   KL_KB=../knowledge_lake_data/knowledge-base node tests/unit.mjs  … 実データの集計も確認（読み取りのみ）
import assert from 'assert';
import { promises as fs } from 'fs';
import path from 'path';
import { normalizeIndex, slugify, safeRelPath, joinRel, kindFromLabel, stats } from '../js/kb/core.js';
import { fullModel, filesOf } from '../js/kb/model.js';
import { searchEntries } from '../js/kb/search.js';
import { digest, extractSteps } from '../js/kb/digest.js';

let pass = 0;
const t = (name, fn) => {
  try {
    fn();
    pass++;
    console.log('PASS', name);
  } catch (e) {
    console.log('FAIL', name, '\n  ', e.message);
    process.exitCode = 1;
  }
};

t('slugify は build-index.mjs と同じ規則', () => {
  assert.strictEqual(slugify('Sample front-end スキル'), 'sample-front-end-スキル');
  assert.strictEqual(slugify('必ず高い effort / 上位モデルで動かす'), '必ず高い-effort--上位モデルで動かす');
});

const BT = '`';
t('要点の抽出：表＋太字見出し形式', () => {
  const md = [
    '### Sample Tool', '**一言説明**: 例の道具', '', '| 項目 | 内容 |', '|---|---|', '| URL | https://example.com/tool |', '',
    '**できること（要約）**: 例を作る。', '', '**Claude Code での活用方法・連携方法**', '- 一つ目の使い方', '- 二つ目の使い方', '- 三つ目', '',
    '**導入・設定例**', BT.repeat(3) + 'bash', 'npx sample', BT.repeat(3), '**メリット** / **デメリット・制約**', '- メリット: 速い', '- デメリット: 古い',
  ].join('\n');
  const d = digest(md);
  assert.deepStrictEqual(d.points.map((p) => p.label), ['使い方', 'できること']);
  assert.strictEqual(d.points[0].text, '一つ目の使い方 ／ 二つ目の使い方');
  assert.strictEqual(d.url, 'https://example.com/tool');
  assert.strictEqual(d.install, '');
  assert.strictEqual(d.caution, '古い');
});

t('要点の抽出：箇条書き形式・括弧付きラベル・予備の概要', () => {
  const inst = `${BT}npm i x${BT}`;
  const d = digest(['### X', '- URL: https://example.org/x / ライセンス: MIT', '- 要点（論文の主張）:', '  - 主張その1', `- 導入: ${inst}`, '- 注意: 未検証'].join('\n'));
  assert.strictEqual(d.points[0].label, 'できること');
  assert.strictEqual(d.points[0].text, '主張その1');
  assert.strictEqual(d.url, 'https://example.org/x');
  assert.strictEqual(d.install, inst);
  assert.strictEqual(d.caution, '未検証');
  const ap = digest(['### Y', '**一言説明**: 悪い例', '- 根拠: 調査より', '- 対策: こうする'].join('\n'));
  assert.deepStrictEqual(ap.points.map((p) => p.label), ['対策', '根拠']);
  const plain = digest(['### Z', '**一言説明**: なし', '', 'ラベルの無い本文の段落がここにあります。'].join('\n'));
  assert.deepStrictEqual(plain.points, [{ label: '概要', text: 'ラベルの無い本文の段落がここにあります。' }]);
});

t('手順の抽出：「手順」節の番号付きリスト', () => {
  const st = extractSteps(['### W', '#### 手順', '1. 準備する', '2. 実行する', '#### 注意', '- x'].join('\n'));
  assert.deepStrictEqual(st.items, ['準備する', '実行する']);
});

t('パスはベースの外に出ない', () => {
  assert.strictEqual(safeRelPath('../../etc/passwd'), '');
  assert.strictEqual(joinRel('categories/design/a.md', '../../workflows/x.md'), 'workflows/x.md');
  assert.strictEqual(joinRel('a.md', '../x.md'), '');
});

t('異常行は隔離し、重複 id を上書きしない', () => {
  const idx = normalizeIndex({
    generatedAt: 'x',
    entries: [
      { id: 'a', title: 'A', tags: ['MCP', 'mcp', ' Ｍｃｐ '], scores: [5, 9, 1, 2, 3, 4] },
      { id: 'a', title: 'A2' },
      { id: '', title: 'empty' },
      null,
      { id: 'b', title: 'B', scores: [1, 2] },
    ],
  });
  assert.strictEqual(idx.entries.length, 2);
  assert.strictEqual(idx.quarantined.length, 3);
  assert.deepStrictEqual(idx.byId.get('a').tags, ['mcp']);
  assert.deepStrictEqual(idx.byId.get('a').scores, [5, null, 1, 2, 3, 4]);
  assert.deepStrictEqual(idx.byId.get('b').scores, [null, null, null, null, null, null]);
  assert.strictEqual(idx.byId.get('b').genre, 'unknown');
});

t('ラベルから関係の種類', () => {
  assert.strictEqual(kindFromLabel('類似・代替'), 'alternative');
  assert.strictEqual(kindFromLabel('組み合わせ'), 'complement');
  assert.strictEqual(kindFromLabel('情報源'), 'reference');
});

const md = [
  '# F',
  '',
  '### Alpha',
  '<!-- kb: id=alpha -->',
  '**類似・代替**: [Beta](#beta), [Out](https://example.com/x)',
  '```',
  '[NotALink](#beta)',
  '```',
  '`[code](#beta)` [Self](#alpha) [Missing](#nope) [Esc](../../../x.md)',
  '#### Sub of alpha',
  '',
  '---',
  '',
  '### Beta',
  '<!-- kb: id=beta -->',
  '[sub](#sub-of-alpha) [other](g.md)',
].join('\n');

t('明示リンク：コード内・自己・未解決を除外し、根拠を残す', () => {
  const idx = normalizeIndex({
    entries: [
      { id: 'alpha', title: 'Alpha', file: 'd/f.md', anchor: 'alpha', tags: ['x', 'y'], scores: [1, 1, 1, 1, 1, 1] },
      { id: 'beta', title: 'Beta', file: 'd/f.md', anchor: 'beta', tags: ['x', 'y'], scores: [1, 1, 1, 1, 1, 1] },
      { id: 'gamma', title: 'Gamma', file: 'd/g.md', anchor: 'gamma', tags: ['z'], scores: [1, 1, 1, 1, 1, 1] },
    ],
  });
  const texts = new Map([['d/f.md', md], ['d/g.md', '### Gamma\n<!-- kb: id=gamma -->\n']]);
  const m = fullModel(idx, texts);
  const ex = m.explicit;
  const ab = ex.find((e) => e.source === 'alpha' && e.target === 'beta');
  assert.ok(ab, 'alpha→beta');
  assert.strictEqual(ab.kind, 'alternative');
  assert.strictEqual(ab.evidence.length, 1, 'コード内のリンクは数えない');
  const ba = ex.find((e) => e.source === 'beta' && e.target === 'alpha');
  assert.strictEqual(ba.evidence[0].method, 'markdown-link:anchor-in-section');
  assert.ok(ex.find((e) => e.source === 'beta' && e.target === 'gamma'), '1 項目のファイルへのリンク');
  assert.strictEqual(m.unresolved.length, 2, '存在しない見出しと範囲外パス');
  assert.strictEqual(m.external.get('alpha')[0].url, 'https://example.com/x');
  assert.ok(!m.sections.get('alpha').markdown.includes('---'), '区切り線は節に含めない');
});

t('検索：日本語・英語・ID・タグと一致理由', () => {
  const idx = normalizeIndex({
    entries: [
      { id: 'clipmaker', title: 'ClipMaker', oneLine: 'React で動画編集', tags: ['video'], scores: [5, 5, 5, 5, 5, 5] },
      { id: 'token-diet', title: 'トークン削減の型', oneLine: 'コストを下げる', tags: ['token-saving'], scores: [3, 3, 3, 3, 3, 3] },
    ],
  });
  assert.strictEqual(searchEntries(idx.entries, '動画編集')[0].entry.id, 'clipmaker');
  assert.strictEqual(searchEntries(idx.entries, 'ＣＬＩＰＭＡＫＥＲ')[0].entry.id, 'clipmaker');
  const r = searchEntries(idx.entries, 'token-saving');
  assert.strictEqual(r[0].entry.id, 'token-diet');
  assert.ok(r[0].reasons.includes('タグ'));
  assert.strictEqual(searchEntries(idx.entries, '存在しない語').length, 0);
});

const kb = process.env.KL_KB;
if (kb) {
  const root = path.resolve(kb);
  const raw = JSON.parse(await fs.readFile(path.join(root, 'index.json'), 'utf8'));
  const idx = normalizeIndex(raw);
  const texts = new Map();
  for (const f of filesOf(idx)) texts.set(f, await fs.readFile(path.join(root, f), 'utf8').catch(() => null));
  const t0 = Date.now();
  const m = fullModel(idx, texts);
  const ms = Date.now() - t0;
  const s = stats(idx.entries);
  t('実データ：件数・分類・ID 重複なし', () => {
    assert.strictEqual(idx.entries.length, raw.entries.length);
    assert.strictEqual(idx.quarantined.length, 0);
    assert.strictEqual(s.genres.size, 14);
  });
  t('実データ：全項目の節が見つかる', () => assert.deepStrictEqual(m.missingAnchors, []));
  t('実データ：エッジの端はすべて実在 ID', () => {
    m.edges.forEach((e) => assert.ok(idx.byId.has(e.source) && idx.byId.has(e.target), e.id));
  });
  const kinds = {};
  m.explicit.forEach((e) => (kinds[e.kind] = (kinds[e.kind] || 0) + 1));
  const isolated = [...m.degree].filter(([, d]) => d === 0).length;
  const top = [...m.degree].sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(JSON.stringify({
    entries: idx.entries.length, genres: s.genres.size, generatedAt: idx.generatedAt,
    verified: s.verified, maturity: s.maturity,
    explicitEdges: m.explicit.length, explicitKinds: kinds, tagEdges: m.tag.edges.length,
    ignoredTags: m.tag.ignoredTags, unresolvedLinks: m.unresolved.length, isolated, topDegree: top, buildMs: ms,
  }, null, 1));
}
console.log(`\n${pass} passed`);
