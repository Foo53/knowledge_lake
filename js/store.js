// 設定・データ・送信待ちキュー（端末の localStorage に保存）
import { GitHubBackend, LocalBackend } from './github.js';

const K = { settings: 'kl.settings', index: 'kl.index', queue: 'kl.queue' };

export const DEFAULT_SETTINGS = { source: 'github', owner: 'Foo53', repo: 'knowledge_lake_data', branch: 'main', token: '', kbPath: 'knowledge-base' };

const load = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
};
const save = (key, v) => localStorage.setItem(key, JSON.stringify(v));

export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...load(K.settings, {}) });
export function saveSettings(s) {
  save(K.settings, s);
}
export const isConfigured = (s = getSettings()) => s.source === 'local' || Boolean(s.owner && s.repo && s.token);

export function backend(s = getSettings()) {
  return s.source === 'local' ? new LocalBackend() : new GitHubBackend(s);
}

// ---- ナレッジ（index.json） ----

export const data = {
  index: null, // { generatedAt, genres, notes, ... }
  fetchedAt: 0,
  inboxCount: null,
  error: null,
  genreMap: new Map(),
};

function setIndex(index, fetchedAt) {
  data.index = index;
  data.fetchedAt = fetchedAt;
  data.genreMap = new Map((index.genres || []).map((g) => [g.id, g]));
}

export function loadCached() {
  const c = load(K.index, null);
  if (c && c.index) setIndex(c.index, c.fetchedAt);
  return Boolean(c);
}

export async function refresh() {
  const b = backend();
  let text;
  try {
    text = await b.getText('index.json');
  } catch (e) {
    if (e.status === 404) {
      data.error = 'index.json がまだありません。家で /ingest を実行すると作られます。';
      return false;
    }
    throw e;
  }
  const index = JSON.parse(text);
  const now = Date.now();
  setIndex(index, now);
  data.error = null;
  try {
    save(K.index, { index, fetchedAt: now });
  } catch (e) {
    // 容量超過時はキャッシュしない（表示は続ける）
    localStorage.removeItem(K.index);
  }
  return true;
}

export async function refreshInboxCount() {
  const names = await backend().list('inbox');
  data.inboxCount = names.filter((n) => n.endsWith('.json')).length;
  return data.inboxCount;
}

export function clearCache() {
  localStorage.removeItem(K.index);
  data.index = null;
  data.fetchedAt = 0;
}

export const noteById = (id) => (data.index ? data.index.notes.find((n) => n.id === id) : null);

// ---- 受け箱への追加 ----

function inboxName(date) {
  const z = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${z(date.getMonth() + 1)}${z(date.getDate())}-${z(date.getHours())}${z(date.getMinutes())}${z(date.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6);
  return `inbox/${stamp}-${rand}.json`;
}

function localIso(d) {
  const z = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}${sign}${z(Math.floor(Math.abs(off) / 60))}:${z(Math.abs(off) % 60)}`;
}

export function makeInboxItem({ url, memo, sharedText, via }) {
  const now = new Date();
  return {
    path: inboxName(now),
    item: { url, memo: memo || '', sharedText: sharedText || '', createdAt: localIso(now), via, attempts: 0, lastError: null },
  };
}

async function send({ path, item }) {
  await backend().create(path, JSON.stringify(item, null, 2) + '\n', `inbox: ${item.url}`);
}

export const getQueue = () => load(K.queue, []);

// 送信。通信できないときは端末に保留して true（queued）を返す
export async function addToInbox(entry) {
  try {
    await send(entry);
    return { queued: false };
  } catch (e) {
    if (e.status) throw e; // API が返したエラー（認証など）は保留しても直らない
    save(K.queue, getQueue().concat(entry));
    return { queued: true };
  }
}

export async function flushQueue() {
  const q = getQueue();
  if (!q.length || !isConfigured()) return 0;
  const rest = [];
  let sent = 0;
  for (const entry of q) {
    try {
      await send(entry);
      sent++;
    } catch (e) {
      rest.push(entry);
    }
  }
  save(K.queue, rest);
  return sent;
}
