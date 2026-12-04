// Repository / Data adapter：既存の取得経路（GitHub API またはローカル dev-server）から
// ナレッジの index.json と Markdown を読み取りだけで取得する。書き込みは一切しない。
// 派生データ（本文の節・関係）は index の内容ハッシュをキーに IndexedDB へキャッシュする。
import { normalizeIndex, safeRelPath } from './core.js';
import { baseModel, fullModel, filesOf } from './model.js';

const DB = 'kl-kb';
const STORE = 'cache';

function idb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}
async function idbGet(key) {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    const r = db.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => resolve(null);
  });
}
async function idbSet(key, value) {
  const db = await idb();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
  });
}
// 接頭辞が同じで、残すキー以外を消す（索引の更新ごとに本文が溜まらないように）
async function idbDeletePrefix(prefix, keep) {
  const db = await idb();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if (String(c.key).indexOf(prefix) === 0 && c.key !== keep) c.delete();
      c.continue();
    };
    tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
  });
}

export async function clearKbCache() {
  const db = await idb();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = tx.onerror = () => resolve();
  });
}

export function hashText(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

async function pool(items, n, fn) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const k = i++;
      await fn(items[k], k);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

// backend: { getText(path) }。kbPath: データリポジトリ内のナレッジのフォルダ（設定で変更可）
export async function loadKnowledge({ backend, kbPath, sourceKey, onBase, onProgress, signal }) {
  const base = safeRelPath(kbPath || '');
  if (kbPath && !base) throw new Error(`ナレッジのフォルダ「${kbPath}」は使えません（データの外を指しています）`);
  const p = (f) => (base ? base + '/' : '') + f;
  let text;
  let fromCache = false;
  try {
    text = await backend.getText(p('index.json'));
  } catch (e) {
    const last = await idbGet(`last|${sourceKey}`);
    if (!last) {
      const err = new Error(e.status === 404 ? `${p('index.json')} が見つかりません（設定の「ナレッジのフォルダ」を確認）` : e.message);
      err.status = e.status;
      throw err;
    }
    text = last.text;
    fromCache = true;
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`index.json を読めません（JSON の形式エラー）: ${e.message}`);
  }
  const index = normalizeIndex(raw);
  const hash = hashText(text);
  if (!fromCache) idbSet(`last|${sourceKey}`, { text, savedAt: Date.now() });
  const base0 = baseModel(index);
  Object.assign(base0, { hash, fromCache, kbPath: base });
  if (onBase) onBase(base0);

  // 本文：キャッシュがあれば使い、なければ全ファイルを並列で取得
  const key = `md|${sourceKey}|${base}|${hash}`;
  const cached = await idbGet(key);
  const texts = new Map();
  const failed = [];
  const files = filesOf(index);
  if (cached && cached.files) cached.files.forEach(([f, t]) => texts.set(f, t));
  else {
    let done = 0;
    await pool(files, 6, async (f) => {
      if (signal && signal.aborted) return;
      try {
        texts.set(f, await backend.getText(p(f)));
      } catch (e) {
        failed.push({ file: f, error: e.message });
      }
      done++;
      if (onProgress) onProgress(done, files.length);
    });
    if (!failed.length) {
      idbSet(key, { files: [...texts], savedAt: Date.now() }).then(() => idbDeletePrefix(`md|${sourceKey}|${base}|`, key));
    }
  }
  let changelog = null;
  try {
    changelog = await backend.getText(p('CHANGELOG.md'));
  } catch (e) {
    /* 無くてもよい */
  }
  const full = fullModel(index, texts);
  Object.assign(full, { hash, fromCache, failedFiles: failed, kbPath: base, changelog, mdFromCache: Boolean(cached) });
  return full;
}
