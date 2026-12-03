# knowledge_lake

SNS で見つけた AI 技術情報の URL をスマホから送り、家で Claude Code に要約・分類・重複統合・関連付けをさせて、
ブラウザ（PC / Android）で読むためのナレッジベースの閲覧・入力アプリ（PWA）。

- データは非公開の別リポジトリ（`knowledge_lake_data`）にあり、このアプリは GitHub API で読み書きする。
- このリポジトリにデータは含まれない。
- 仕様: [docs/spec.md](docs/spec.md)

## ローカルで確認する

```
node tools/dev-server.mjs
```

http://localhost:5173/ を開き、設定で「ローカル（開発用）」を選ぶと、隣のフォルダ `../knowledge_lake_data` を表示する。

## 構成

| パス | 内容 |
|---|---|
| `index.html` / `css/` / `js/` | アプリ本体（ビルド不要の ES モジュール） |
| `manifest.webmanifest` / `sw.js` | PWA（Android の共有メニューから送れる） |
| `vendor/` | marked 18.4.0 / DOMPurify 3.5.1 |
| `tools/` | ローカル確認用サーバー、アイコン生成 |

アプリを更新したら `sw.js` の `VERSION` を上げる（端末のキャッシュを更新するため）。
