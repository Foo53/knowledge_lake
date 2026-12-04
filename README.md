# knowledge_lake

SNS で見つけた AI 技術情報の URL をスマホから送り、家で Claude Code に要約・分類・重複統合・関連付けをさせて、
ブラウザ（PC / Android）で読むためのナレッジベースの閲覧・入力アプリ（PWA）。

- データは非公開の別リポジトリ（`knowledge_lake_data`）にあり、このアプリは GitHub API で読み書きする。
- このリポジトリにデータは含まれない。
- 仕様: [docs/spec.md](docs/spec.md)

## 画面

- 知識グラフ（Galaxy / 放射状 Focus、3D/2D。左に星と連動する項目リスト、星に触れると概要カード）、ナレッジ一覧、発見、分析、更新履歴、ワークフロー
- 検索欄はヘッダーの 1 つ（/ または Ctrl+K）。入力で候補を出し、今の画面も絞り込む
- 詳細パネルは一言説明・使いどころ（本文から抜粋）・関係・本文。幅はドラッグで変更、大きく開くこともできる
- 本文は図解で表示する（よく使う項目は手作りの図解、それ以外は Markdown の構造から自動で整える）。元の文章にも切り替えられる。作り方: [docs/visual-guide.md](docs/visual-guide.md)
- 既存のノート一覧・詳細・URL 追加（Android 共有メニュー）・設定
- データはナレッジベース（データリポジトリ内の `knowledge-base/`、設定で変更可）を読み取りだけで表示する
- 実装の記録と検証結果: [docs/implementation-notes.md](docs/implementation-notes.md)、見た目と操作のルール: [docs/DESIGN.md](docs/DESIGN.md)

## ローカルで確認する

```
node tools/dev-server.mjs                       # 隣の ../knowledge_lake_data を読む
node tools/dev-server.mjs --data ../my-data    # データの場所を変える（環境変数 KL_DATA_DIR でも可）
```

http://localhost:5173/ を開き、設定で「ローカル（開発用）」を選ぶ。

## テスト

```
npm install          # 開発用（playwright-core・axe-core）。ブラウザは既存の Microsoft Edge を使う
npm test             # 関係抽出・検索などの単体テスト（KL_KB=<knowledge-base のパス> で実データも集計）
npm run e2e          # dev-server を起動した状態で E2E と a11y 検査（実データを読むので結果は公開しない）
npm run shots -- r1 "#/galaxy" --vp=1440x900   # スクリーンショット（tmp-shots/、gitignore 済み）
node tools/visual/check.mjs --all --shots       # 本文の図解の検査（形式・語句の欠け・文字の重なり・はみ出し）
```

## 構成

| パス | 内容 |
|---|---|
| `index.html` / `css/` / `js/` | アプリ本体（ビルド不要の ES モジュール） |
| `js/kb/` | 索引の検証・正規化、本文の節抽出、明示リンク・推定関係、検索、データ取得 |
| `js/graph/` | レイアウト（俯瞰・放射状 Focus）と Canvas2D レンダラー |
| `js/views/` | 各画面と Inspector（詳細パネル）・ヘッダーの検索欄・絞り込みチップ |
| `manifest.webmanifest` / `sw.js` | PWA（Android の共有メニューから送れる） |
| `vendor/` | marked 18.4.0 / DOMPurify 3.5.1 |
| `tools/` | ローカル確認用サーバー、アイコン生成 |
| `tools/visual/` | 本文の図解づくりの道具（材料の表示・一覧の生成・検査とプレビュー） |
| `tests/` | 単体テスト・E2E・スクリーンショット |

アプリを更新したら `sw.js` の `VERSION` を上げる（端末のキャッシュを更新するため）。
