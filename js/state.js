// 画面の状態（URL に載せるもの）と、端末に保存する表示設定・お気に入り・履歴。
// URL には再現に必要な状態だけを載せる（カメラ座標などはセッション内のみ）。

export const VIEWS = ['galaxy', 'library', 'discover', 'workflows', 'analytics', 'timeline'];
const LIST_KEYS = ['genre', 'type', 'mat', 'ver', 'tag'];
const DEFAULTS = { sel: '', q: '', sort: 'score', dir: 'desc', page: 1, mode: '3d', hop: 1, rel: 'all', cl: '', preset: '', fav: false, more: 0 };

export function emptyState() {
  const s = Object.assign({ view: 'galaxy' }, DEFAULTS);
  LIST_KEYS.forEach((k) => (s[k] = []));
  return s;
}

// '#/library?genre=design&sel=x' → { view, ...state }。旧ルート（#/note/:id など）は legacy として返す。
export function parseHash(hash) {
  const h = (hash || '').replace(/^#/, '') || '/';
  const qAt = h.indexOf('?');
  const pathPart = qAt >= 0 ? h.slice(0, qAt) : h;
  const params = new URLSearchParams(qAt >= 0 ? h.slice(qAt + 1) : '');
  const segs = pathPart.split('/').filter(Boolean);
  const s = emptyState();
  const v = segs[0] || '';
  if (!v) s.view = '';
  else if (VIEWS.indexOf(v) >= 0) s.view = v;
  else {
    s.view = 'legacy';
    let arg = segs[1] || '';
    try {
      arg = decodeURIComponent(arg);
    } catch (e) {
      /* 不正な % はそのまま */
    }
    s.legacy = { view: v, arg };
  }
  params.forEach((val, key) => {
    if (LIST_KEYS.indexOf(key) >= 0) s[key] = val.split(',').filter(Boolean);
    else if (key === 'page' || key === 'hop' || key === 'more') s[key] = Math.max(0, parseInt(val, 10) || 0) || DEFAULTS[key];
    else if (key === 'fav') s.fav = val === '1';
    else if (key in DEFAULTS) s[key] = val;
  });
  if (s.mode !== '2d') s.mode = '3d';
  if (s.hop !== 2) s.hop = 1;
  if (s.rel !== 'explicit') s.rel = 'all';
  if (s.dir !== 'asc') s.dir = 'desc';
  return s;
}

// view ごとに意味のあるキーだけを URL に載せる
const KEYS_FOR = {
  galaxy: ['sel', 'q', 'mode', 'hop', 'rel', 'cl', 'more'].concat(LIST_KEYS, ['fav']),
  library: ['sel', 'q', 'sort', 'dir', 'page'].concat(LIST_KEYS, ['fav']),
  discover: ['sel', 'preset'],
  workflows: ['sel'],
  analytics: ['q'].concat(LIST_KEYS, ['fav']),
  timeline: ['sel'],
};

export function toHash(s) {
  const p = new URLSearchParams();
  (KEYS_FOR[s.view] || []).forEach((k) => {
    const v = s[k];
    if (Array.isArray(v)) {
      if (v.length) p.set(k, v.join(','));
    } else if (k === 'fav') {
      if (v) p.set('fav', '1');
    } else if (v !== '' && v != null && v !== DEFAULTS[k]) p.set(k, String(v));
  });
  const q = p.toString();
  return `#/${s.view}${q ? '?' + q : ''}`;
}

export function hasFilters(s) {
  return Boolean(s.q || s.fav || LIST_KEYS.some((k) => s[k].length));
}
export function clearFilters(s) {
  const o = Object.assign({}, s, { q: '', fav: false, page: 1 });
  LIST_KEYS.forEach((k) => (o[k] = []));
  return o;
}

// ---------- 端末に保存する設定 ----------
const PKEY = 'kl.prefs';
export const PRESETS = {
  soft: { graphIntensity: 0.65, uiGlow: 0.1, particles: false },
  balanced: { graphIntensity: 0.85, uiGlow: 0.2, particles: true },
  cinematic: { graphIntensity: 1.15, uiGlow: 0.3, particles: true },
  lowPower: { graphIntensity: 0.25, uiGlow: 0, particles: false, quality: 'low' },
};
const PDEF = {
  preset: 'balanced', graphIntensity: 0.85, uiGlow: 0.2, particles: true, quality: 'auto',
  favorites: [], recent: [], seenNew: [], inspector: true, sidebar: true, hintSeen: false,
};

export function loadPrefs() {
  try {
    return Object.assign({}, PDEF, JSON.parse(localStorage.getItem(PKEY)) || {});
  } catch (e) {
    return Object.assign({}, PDEF);
  }
}
export function savePrefs(p) {
  try {
    localStorage.setItem(PKEY, JSON.stringify(p));
  } catch (e) {
    /* 保存できなくても表示は続ける */
  }
}
export function resetAppearance(p) {
  return Object.assign(p, { preset: 'balanced', graphIntensity: 0.85, uiGlow: 0.2, particles: true, quality: 'auto' });
}
