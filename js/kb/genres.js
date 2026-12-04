// 14 分類（10 分野 + 4 文書分類）の表示名と色。色は design/tokens.json の graph.genre / colors.genre。
// 未知の分類が来ても落ちないように、表示名・色は既定値にフォールバックする。

export const GENRES = [
  { id: 'claude-code', name: 'Claude Code', short: 'Claude Code', ui: '#65E6F4', star: '#28D9F5' },
  { id: 'ai-research', name: 'AI 先進技術・研究', short: 'AI 研究', ui: '#91A9FF', star: '#8F9DFF' },
  { id: 'information-gathering', name: '情報収集・分析', short: '情報収集', ui: '#78C9FA', star: '#5AB9FF' },
  { id: 'design', name: 'デザイン・クリエイティブ', short: 'デザイン', ui: '#B69CFF', star: '#E291E4' },
  { id: 'knowledge-management', name: 'ナレッジ・メモリ管理', short: 'ナレッジ管理', ui: '#71D6C1', star: '#B9D875' },
  { id: 'programming', name: 'プログラミング・開発効率化', short: '開発', ui: '#8AB5F6', star: '#478BF6' },
  { id: 'automation', name: '自動化', short: '自動化', ui: '#68DDB1', star: '#54E6A2' },
  { id: 'game-development', name: 'ゲーム制作', short: 'ゲーム制作', ui: '#EC9BD1', star: '#AA7CFF' },
  { id: 'video-production', name: '動画制作', short: '動画制作', ui: '#F4C47D', star: '#FFAC60' },
  { id: 'others', name: 'その他', short: 'その他', ui: '#A3B5C4', star: '#93A9BA' },
  { id: 'best-practices', name: 'ベストプラクティス', short: 'ベストプラクティス', ui: '#D0D986', star: '#D6D887', doc: true },
  { id: 'anti-patterns', name: 'アンチパターン', short: 'アンチパターン', ui: '#FF8B9C', star: '#F08098', doc: true },
  { id: 'use-cases', name: '活用事例', short: '活用事例', ui: '#E6AD96', star: '#E5AA91', doc: true },
  { id: 'workflows', name: 'ワークフロー', short: 'ワークフロー', ui: '#B1E0A2', star: '#7BD8BC', doc: true },
];

const UNKNOWN = { name: '未分類', short: '未分類', ui: '#A3B5C4', star: '#93A9BA' };
const BY_ID = new Map(GENRES.map((g) => [g.id, g]));

export function genreInfo(id) {
  return BY_ID.get(id) || { ...UNKNOWN, id: id || 'unknown', name: id ? `未分類（${id}）` : '未分類', unknown: true };
}

export const SCORE_LABELS = ['実用性', '有用性', '導入容易性', '信頼性', '将来性', '独自性'];
export const MATURITY_ORDER = ['実用段階', '開発・改善段階', '実験段階', '研究段階', '開発停止・非推奨', '不明'];
export const VERIFIED_ORDER = ['文献確認', '部分確認', '未確認'];
