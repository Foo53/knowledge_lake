// 使い方：目的別の早見表（設定なしでも読める）
import { $$, toast } from '../util.js';

const cmd = (c) => `<div class="hp-cmd"><code>${c}</code><button type="button" class="link hp-copy" data-copy="${c}" aria-label="コピー">コピー</button></div>`;

export function renderHelp(root) {
  root.innerHTML = `
    <article class="help">
      <h1>使い方</h1>
      <p class="muted">見る・増やす・開発で使う、の 3 つだけ覚えれば十分です。</p>

      <h2>1. 見る（このアプリ）</h2>
      <ul class="hp-list">
        <li><b>知識グラフ</b>：分類の星図。分類 → 項目の順にたどる</li>
        <li><b>ナレッジ一覧</b>：表で探す・並べ替える</li>
        <li><b>発見</b>：評価上位・<span class="new-mark">★</span> 新着など。<span class="new-mark">★</span> は開くと消える</li>
        <li><b>検索</b>：<kbd>/</kbd> か <kbd>Ctrl</kbd>+<kbd>K</kbd></li>
      </ul>

      <h2>2. 増やす</h2>
      <div class="hp-flow" aria-label="URL がナレッジになるまで">
        <span>URL を追加</span><i>→</i><span><a href="#/inbox">受け箱</a></span><i>→</i><span>毎週月曜 7:00 の自動更新</span><i>→</i><span><span class="new-mark">★</span> 新着として表示</span>
      </div>

      <h3>気になる記事・リポジトリを取り込む</h3>
      <p>左メニュー「その他 → <a href="#/add">URL を追加</a>」に貼るだけ（スマホは共有メニューから）。待たずに取り込むときは下の「Claude Code で」の手順で：</p>
      ${cmd('/kb-update inbox all')}
      <p class="muted">X の投稿は自動更新では読めません。<code>claude --chrome</code> で起動して上を実行すると読めます。</p>
      <p>送った URL と一言メモは「その他 → <a href="#/inbox">受け箱</a>」で確かめられます（未処理の一覧と、最近の処理の結果）。取り込まれた項目では、本文の「受け箱のメモ」にメモが残ります。</p>

      <h3>テーマを決めて調べる</h3>
      ${cmd('/kb-update topic Unity の自動テスト')}
      <p class="muted">調べ済みの範囲を確かめてから、足りない部分だけを調べて追加します。</p>

      <h3>Claude Code で</h3>
      <p><code>knowledge_lake_data</code> フォルダで <code>claude --add-dir ..\knowledge_lake</code> と起動してから打ちます（アプリの開発も同じ窓でできます）。ほかのフォルダでは <code>/kb-update</code> が出ません。</p>
      <table class="hp-table">
        <tbody>
          <tr><td><code>/kb-update</code></td><td>現状と、次にやるとよい更新</td></tr>
          <tr><td><code>/kb-update inbox all</code></td><td>受け箱をすべて取り込む</td></tr>
          <tr><td><code>/kb-update topic &lt;テーマ&gt;</code></td><td>テーマを決めて調べる</td></tr>
          <tr><td><code>/kb-update freshness</code></td><td>古くなった項目を確かめ直す</td></tr>
          <tr><td><code>/kb-update release</code></td><td>Claude Code の新リリースを反映</td></tr>
          <tr><td><code>/kb-update papers</code></td><td>論文を追加</td></tr>
          <tr><td><code>/kb-update discover</code></td><td>分類を持ち回りで新着探し</td></tr>
        </tbody>
      </table>
      <p class="muted">終わると自動で保存（push）され、このアプリに <span class="new-mark">★</span> で出ます。</p>

      <h2>3. 開発で使う</h2>
      <p>新しいプロジェクトや初めての種類の開発では、Claude Code が自動でこのナレッジから使える手法・ツールを調べて提案します。自分から頼むときは：</p>
      ${cmd('kb-dev-setup で〇〇に使えるものを調べて')}

      <h2>困ったとき</h2>
      <ul class="hp-list">
        <li><b><code>/kb-update</code> が出ない</b>：起動したフォルダが違う。<code>/cd</code> で <code>knowledge_lake_data</code> へ移るか、そこで起動し直す</li>
        <li><b>X の URL が受け箱に残る</b>：<code>claude --chrome</code> で <code>/kb-update inbox all</code></li>
        <li><b>★ をまとめて消したい</b>：発見 →「★ 新着」→「すべて既読にする」</li>
        <li><b>新しい項目が出ない</b>：ページを再読み込み</li>
      </ul>
    </article>`;

  $$('.hp-copy', root).forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.copy;
      if (navigator.clipboard && navigator.clipboard.writeText)
        navigator.clipboard.writeText(t).then(() => toast('コピーしました', 'ok'), () => toast('コピーできませんでした', 'error'));
      else toast('コピーできませんでした', 'error');
    })
  );
}
