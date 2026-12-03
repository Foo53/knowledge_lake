// トークンでデータリポジトリに接続できるかを調べる（トークン自体は表示しない）。
//   1. トークンをクリップボードにコピーする
//   2. node tools/check-token.mjs [owner/repo]
// 環境変数 GH_TOKEN があればそちらを使う。
import https from 'https';
import { execSync } from 'child_process';

const arg = process.argv[2] || '';
if (/^(github_pat_|ghp_)/.test(arg)) {
  console.error('⚠ トークンは引数に書かないでください（コマンド履歴や画面に残ります）。クリップボードから読み込みます。');
  console.error('  書いてしまったトークンは GitHub で削除して作り直してください。');
  process.exit(1);
}
const target = arg || 'Foo53/knowledge_lake_data';
let token = process.env.GH_TOKEN;
if (!token) {
  try {
    token = execSync('powershell -NoProfile -Command Get-Clipboard', { encoding: 'utf8' });
  } catch (e) {
    console.error('クリップボードを読めませんでした。GH_TOKEN を設定してください');
    process.exit(1);
  }
}
const raw = token;
token = token.trim();

function get(path) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: 'api.github.com',
        path,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'knowledge-lake-check',
        },
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(body);
          } catch (e) {
            /* JSON でない */
          }
          resolve({ status: res.statusCode, headers: res.headers, json });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

const kind = token.startsWith('github_pat_') ? 'fine-grained' : token.startsWith('ghp_') ? 'classic' : '不明な形式（トークンではない文字列かもしれません）';
console.log(`トークンの種類: ${kind} / ${token.length} 文字${raw !== token ? '（前後の空白・改行を除去）' : ''}${/\s/.test(token) ? ' / ⚠ 途中に空白・改行があります' : ''}`);

const me = await get('/user');
console.log(`持ち主 (GET /user): ${me.status} ${me.json && me.json.login ? me.json.login : me.json && me.json.message}`);
if (me.headers['github-authentication-token-expiration']) console.log(`有効期限: ${me.headers['github-authentication-token-expiration']}`);

const repo = await get(`/repos/${target}`);
console.log(`接続先 (GET /repos/${target}): ${repo.status} ${repo.status === 200 ? (repo.json.private ? '非公開' : '公開') : repo.json && repo.json.message}`);
if (repo.headers['x-accepted-github-permissions']) console.log(`  必要な権限: ${repo.headers['x-accepted-github-permissions']}`);

const inbox = await get(`/repos/${target}/contents/inbox?ref=main`);
console.log(`受け箱の読み取り: ${inbox.status}${Array.isArray(inbox.json) ? ` (${inbox.json.length} ファイル)` : ' ' + (inbox.json && inbox.json.message)}`);

const repos = await get('/user/repos?per_page=100&sort=updated');
if (Array.isArray(repos.json)) {
  console.log(`このトークンで見えるリポジトリ (${repos.json.length} 件):`);
  for (const r of repos.json) console.log(`  - ${r.full_name}${r.private ? '（非公開）' : ''} push=${r.permissions ? r.permissions.push : '?'}`);
} else {
  console.log(`見えるリポジトリ一覧: ${repos.status} ${repos.json && repos.json.message}`);
}
