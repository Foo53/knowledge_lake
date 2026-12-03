// GitHub REST API（データリポジトリの読み書き）

const API = 'https://api.github.com';

function b64utf8(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function explain(res) {
  let detail = '';
  try {
    detail = (await res.json()).message || '';
  } catch (e) {
    /* 本文なし */
  }
  if (res.status === 401) return 'トークンが無効です（期限切れ・入力ミス）';
  if (res.status === 403) return /rate limit/i.test(detail) ? 'GitHub API の回数制限に達しました。しばらく待ってください' : `権限が足りません（Contents の Read and write が必要）: ${detail}`;
  if (res.status === 404) return '見つかりません（リポジトリ名・ブランチ・トークンの対象リポジトリを確認）';
  if (res.status === 409 || res.status === 422) return `書き込みが衝突しました: ${detail}`;
  return `GitHub API エラー ${res.status}: ${detail}`;
}

export class GitHubBackend {
  constructor({ owner, repo, branch, token }) {
    this.owner = owner;
    this.repo = repo;
    this.branch = branch || 'main';
    this.token = token;
  }

  async req(path, { method = 'GET', accept = 'application/vnd.github+json', body } = {}) {
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(API + path, { method, headers, body: body && JSON.stringify(body), cache: 'no-store' });
    if (!res.ok) {
      const e = new Error(await explain(res));
      e.status = res.status;
      throw e;
    }
    return res;
  }

  contents(path) {
    const p = path.split('/').map(encodeURIComponent).join('/');
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${p}`;
  }

  async getText(path) {
    const res = await this.req(`${this.contents(path)}?ref=${encodeURIComponent(this.branch)}`, {
      accept: 'application/vnd.github.raw+json',
    });
    return res.text();
  }

  // ディレクトリ内のファイル名一覧（無ければ空）
  async list(dir) {
    try {
      const res = await this.req(`${this.contents(dir)}?ref=${encodeURIComponent(this.branch)}`);
      const items = await res.json();
      return Array.isArray(items) ? items.filter((x) => x.type === 'file').map((x) => x.name) : [];
    } catch (e) {
      if (e.status === 404) return [];
      throw e;
    }
  }

  async create(path, text, message) {
    await this.req(this.contents(path), {
      method: 'PUT',
      body: { message, content: b64utf8(text), branch: this.branch },
    });
  }

  async test() {
    await this.req(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);
    await this.list('inbox');
  }

  // 接続できないときの原因調べ：トークンの種類・持ち主・見えるリポジトリを返す
  async diagnose() {
    const t = this.token;
    const out = {
      tokenKind: t.startsWith('github_pat_') ? 'fine-grained' : t.startsWith('ghp_') ? 'classic' : '不明な形式',
      tokenLength: t.length,
      login: null,
      repos: null,
      notes: [],
    };
    if (/\s/.test(t)) out.notes.push('トークンに空白・改行が含まれています');
    try {
      out.login = (await (await this.req('/user')).json()).login;
    } catch (e) {
      out.notes.push(`トークンの持ち主を取得できません: ${e.message}`);
      return out;
    }
    try {
      const res = await this.req('/user/repos?per_page=100&sort=updated');
      out.repos = (await res.json()).map((r) => `${r.full_name}${r.private ? '（非公開）' : ''}`);
    } catch (e) {
      out.notes.push(`見えるリポジトリを取得できません: ${e.message}`);
    }
    return out;
  }
}

// 開発用：tools/dev-server.mjs 経由で隣のフォルダ ../knowledge_lake_data を読み書きする
export class LocalBackend {
  async req(path, opts) {
    const res = await fetch(`./__data/${path}`, { cache: 'no-store', ...opts });
    if (!res.ok) {
      const e = new Error(res.status === 404 ? '見つかりません（dev-server で開いていますか？）' : `ローカルサーバーのエラー ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return res;
  }
  async getText(path) {
    return (await this.req(path)).text();
  }
  async list(dir) {
    return (await this.req(`${dir}/`)).json();
  }
  async create(path, text) {
    await this.req(path, { method: 'PUT', body: text });
  }
  async test() {
    await this.list('inbox');
  }
}
