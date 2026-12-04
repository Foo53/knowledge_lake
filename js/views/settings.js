// 設定画面：データリポジトリとトークン
import { esc, $, toast } from '../util.js';
import { getSettings, saveSettings, backend, clearCache } from '../store.js';
import { clearKbCache } from '../kb/repository.js';
import { safeRelPath } from '../kb/core.js';

const isLocalHost = () => ['localhost', '127.0.0.1'].includes(location.hostname);

export function renderSettings(root, app) {
  const s = getSettings();
  root.innerHTML = `
    <section class="form">
      <h1>設定</h1>
      ${
        isLocalHost()
          ? `<fieldset class="seg-radio">
              <legend>データの取得元</legend>
              <label><input type="radio" name="source" value="github" ${s.source !== 'local' ? 'checked' : ''}> GitHub</label>
              <label><input type="radio" name="source" value="local" ${s.source === 'local' ? 'checked' : ''}> ローカル（開発用・隣のフォルダ）</label>
            </fieldset>`
          : ''
      }
      <div id="gh">
        <label>GitHub ユーザー名<input id="owner" value="${esc(s.owner)}" autocomplete="off"></label>
        <label>データリポジトリ名<input id="repo" value="${esc(s.repo)}" autocomplete="off"></label>
        <label>ブランチ<input id="branch" value="${esc(s.branch)}" autocomplete="off"></label>
        <label>アクセストークン（fine-grained）
          <input id="token" type="password" value="${esc(s.token)}" autocomplete="off" placeholder="github_pat_...">
        </label>
        <p class="muted small">
          GitHub → Settings → Developer settings → Fine-grained tokens で作成。<br>
          Repository access: データリポジトリのみ ／ Permissions: Contents を Read and write。<br>
          トークンはこの端末の中にだけ保存されます。端末をなくしたら GitHub で失効させてください。
        </p>
      </div>
      <label>ナレッジのフォルダ（データリポジトリ内のパス）
        <input id="kbPath" value="${esc(s.kbPath)}" autocomplete="off" placeholder="knowledge-base">
      </label>
      <p class="muted small">ここにある index.json と Markdown を読み取りだけで表示します（書き込みはしません）。空欄はリポジトリの直下。
        ローカルでは dev-server の <code>--data &lt;フォルダ&gt;</code> または環境変数 <code>KL_DATA_DIR</code> でデータリポジトリの場所も変えられます。</p>
      <button class="primary" id="save">保存して接続テスト</button>
      <p id="result" class="muted"></p>
      <hr>
      <h2>表示</h2>
      <p class="muted small">グラフの発光と UI の発光は別々に調整できます。細かい調整は知識グラフ画面の「表示設定」から。</p>
      <div class="seg-radio" style="padding:8px 12px">
        ${[['soft', 'Soft'], ['balanced', 'Balanced（既定）'], ['cinematic', 'Cinematic'], ['lowPower', '省電力']].map(([k, l]) => `<label><input type="radio" name="look" value="${k}" ${app && app.prefs.preset === k ? 'checked' : ''}> ${l}</label>`).join('')}
      </div>
      <hr>
      <button id="clear">表示用キャッシュを削除</button>
    </section>`;

  const ghBox = $('#gh', root);
  const syncSource = () => {
    const r = root.querySelector('input[name=source]:checked');
    ghBox.hidden = Boolean(r && r.value === 'local');
  };
  root.querySelectorAll('input[name=source]').forEach((r) => r.addEventListener('change', syncSource));
  syncSource();

  $('#save', root).addEventListener('click', async () => {
    const r = root.querySelector('input[name=source]:checked');
    const next = {
      source: r ? r.value : 'github',
      owner: $('#owner', root).value.trim(),
      repo: $('#repo', root).value.trim(),
      branch: $('#branch', root).value.trim() || 'main',
      token: $('#token', root).value.trim(),
      kbPath: $('#kbPath', root).value.trim(),
    };
    if (next.kbPath && !safeRelPath(next.kbPath)) {
      $('#result', root).textContent = 'ナレッジのフォルダは、データリポジトリの中を指すパスにしてください（.. は使えません）。';
      return;
    }
    saveSettings(next);
    clearCache();
    const out = $('#result', root);
    out.textContent = '接続を確認しています…';
    try {
      await backend(next).test();
      const kb = safeRelPath(next.kbPath);
      try {
        await backend(next).getText((kb ? kb + '/' : '') + 'index.json');
        out.textContent = '接続できました。ナレッジの index.json も見つかりました。';
      } catch (err) {
        out.textContent = `接続できました。ただし ${kb ? kb + '/' : ''}index.json が見つかりません（${err.message}）。`;
      }
      toast('保存しました', 'ok');
      document.dispatchEvent(new CustomEvent('kl:settings'));
    } catch (e) {
      out.textContent = `接続できません: ${e.message}`;
      toast('接続できません', 'error');
      const b = backend(next);
      if (b.diagnose) {
        const d = await b.diagnose().catch((err) => ({ notes: [err.message] }));
        const target = `${next.owner}/${next.repo}`.toLowerCase();
        const sees = (d.repos || []).some((r) => r.toLowerCase().startsWith(target + '（') || r.toLowerCase() === target);
        out.innerHTML = `接続できません: ${esc(e.message)}
          <div class="diag">
            <strong>診断</strong>
            <ul>
              <li>トークンの種類: ${esc(d.tokenKind || '?')}（${esc(d.tokenLength || '?')} 文字）</li>
              <li>トークンの持ち主: ${esc(d.login || '取得できず')}</li>
              <li>接続先: ${esc(next.owner)}/${esc(next.repo)}（ブランチ ${esc(next.branch)}）</li>
              ${d.repos ? `<li>このトークンで見えるリポジトリ（${d.repos.length} 件）: ${esc(d.repos.join(', ') || 'なし')}</li>` : ''}
              ${d.repos ? `<li>${sees ? '接続先はトークンから見えています' : '<b>接続先がトークンの対象に入っていません</b>'}</li>` : ''}
              ${(d.notes || []).map((n) => `<li>${esc(n)}</li>`).join('')}
            </ul>
          </div>`;
      }
    }
  });

  root.querySelectorAll('input[name=look]').forEach((r) =>
    r.addEventListener('change', () => {
      if (app) {
        app.setPreset(r.value);
        toast('表示設定を変更しました', 'ok');
      }
    })
  );

  $('#clear', root).addEventListener('click', () => {
    clearCache();
    clearKbCache();
    toast('キャッシュを削除しました');
  });
}
