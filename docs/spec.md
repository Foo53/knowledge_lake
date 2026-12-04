# knowledge_lake 仕様書 v0.2

> **v2 刷新（2026-12-05）**：閲覧の中心をナレッジベース（`knowledge-base/`）に移し、知識グラフ・一覧・分析などを追加した。決定事項と検証結果は [implementation-notes.md](implementation-notes.md)。以下は P1 時点の仕様で、ノート（/ingest）と受け箱の部分は引き続き有効。

SNS などで見つけた AI 技術系の情報を URL だけ素早くメモし、家で Claude Code に
要約・分類・重複統合・関連付けをさせて、ブラウザ（PC / Android）で閲覧するツール。

---

## 1. 決定事項

| 項目 | 決定 |
|---|---|
| 入力 | 専用 PWA の「追加」画面。Android の共有メニューから直接送れる（Web Share Target） |
| 閲覧 | PC・スマホのブラウザ。PWA としてホーム画面にも置ける |
| 構成 | 案A：**アプリは公開リポジトリ＋GitHub Pages**、**データは非公開リポジトリ**。アプリは GitHub API でデータを読み書きする |
| 処理 | 家の PC で Claude Code のカスタムコマンド `/ingest` を実行 |
| 本文取得 | 通常取得 → 失敗時は Chrome（ログイン済み）→ 投稿内リンクの一次情報も読む → 駄目なら「未確認」 |
| 学習管理 | 優先度 S/A/B・状態・試すこと・自分のメモを持つ |
| 出力言語 | 要約は日本語。技術用語・固有名詞は原語のまま |
| 初期データ | `doc/` の参考 xlsx 2冊（168行）を受け箱に seed として投入（同じ URL は統合して 161 件） |
| /ingest の実行 | 手動（ユーザーが家で実行。`/ingest [件数]`、既定 20 件） |
| 見た目 | ダーク基調 |

---

## 2. 全体構成

```
[Android]                         [家のPC]                               [ブラウザ PC/Android]
 SNSアプリ → 共有 → KL PWA「追加」   Claude Code: /ingest                  KL PWA（閲覧）
        │ GitHub API                  1. git pull                          ・一覧 / 詳細
        ▼                             2. inbox を1件ずつ処理                ・グラフ
 knowledge_lake_data (private)  ◀──   3. notes/*.md を作成・更新             ・状態/メモ編集
   inbox/*.json                       4. index.json 再生成      ──▶      （GitHub API で取得）
   notes/*.md                         5. git push
   index.json / state.json
```

### リポジトリ

| リポジトリ | 公開 | 中身 | ローカル |
|---|---|---|---|
| `Foo53/knowledge_lake` | 公開 | 閲覧/入力アプリ（PWA）のソース、仕様書 | `D:\work\dev\knowledge_lake` |
| `Foo53/knowledge_lake_data` | **非公開** | inbox・ノート・索引・状態、`/ingest` コマンド | `D:\work\dev\knowledge_lake_data` |

- アプリのコードは公開されるが、データは含まない。データの取得には端末に保存したトークンが必要。
- `doc/` の参考 xlsx は公開リポジトリに入れない（`.gitignore` するか data 側へ移す）。

### 認証
- GitHub の **fine-grained Personal Access Token** を使う。
  - 対象リポジトリ：`knowledge_lake_data` のみ
  - 権限：Contents = Read and write（それ以外なし）
- アプリの「設定」画面で入力し、その端末の localStorage に保存する。コードには埋め込まない。
- 端末を紛失したら GitHub 上でトークンを失効させる。

---

## 3. データリポジトリの構成

```
knowledge_lake_data/
├─ inbox/                     # 未処理の受け箱（1件1ファイル）
│   └─ 20261203-101530-x7k2.json
├─ notes/                     # ナレッジ本体（1件1ファイル、Obsidianで開ける）
│   └─ building-effective-agents.md
├─ index.json                 # アプリ用の索引（スクリプトで自動生成、手で編集しない）
├─ state.json                 # ユーザーが編集する値（状態・優先度・メモ）
├─ genres.json                # ジャンル定義（名前・説明・色）
├─ tags.json                  # タグ辞書（正規名と別名）
├─ scripts/build-index.mjs    # notes + state → index.json
└─ .claude/commands/ingest.md # /ingest の手順書
```

### 3.1 inbox アイテム
1件1ファイルにするのは、スマホから連続で送ったときに書き込みが衝突しないようにするため。

```json
{
  "url": "https://x.com/xxx/status/123",
  "memo": "並列エージェントの話",
  "sharedText": "共有時に渡された元テキスト（あれば）",
  "createdAt": "2026-12-03T10:15:30+09:00",
  "via": "share",
  "attempts": 0,
  "lastError": null
}
```

### 3.2 ノート `notes/<id>.md`
- `id` は英小文字のスラッグ（例：`claude-code-worktree-tips`）。ファイル名と一致させる。
- **Claude が書く内容**だけを持つ。ユーザーが編集する値は `state.json` に分ける（3.3）。

```markdown
---
id: building-effective-agents
title: Building Effective Agents
oneliner: ワークフローと自律エージェントを区別し、基本パターン5種を整理した設計入門
genre: basics
tags: [agent-loop, workflow, routing]
type: article          # article | docs | paper | video | repo | sns-post | thread | other
author: Anthropic
published: 2024-12
priority: S            # Claude の提案値。ユーザーが変えた値は state.json が優先
verification: verified # verified | partial | unverified
sources:
  - url: https://www.anthropic.com/research/building-effective-agents
    role: primary      # primary | sns | mirror | related
    fetchedVia: web    # web | chrome | none
    addedAt: 2026-12-03
    memo: ""           # inbox で付けた一言メモ
related:
  - id: effective-context-engineering
    reason: エージェント設計の次段として、コンテキスト管理を扱う
createdAt: 2026-12-03
updatedAt: 2026-12-03
---

## 要約
（3〜6行）

## 要点
- …

## 試すこと
- …

## 注意点
- 公開時期・前提バージョン・主張の根拠の強さなど

## 関連
- [[effective-context-engineering]] — コンテキスト管理の発展編
```

本文末尾の `[[...]]` は Obsidian のリンク記法。frontmatter の `related` と同じ内容を書く。

### 3.3 state.json（ユーザーが編集する値）
```json
{
  "building-effective-agents": {
    "status": "done",        // todo | reading | done | tried | archived
    "priority": "A",         // 省略時はノートの提案値
    "memo": "自分の作業にも使えそう",
    "updatedAt": "2026-12-04T21:00:00+09:00"
  }
}
```
- アプリはここだけを書き換える。Claude はノート統合時の id 付け替え以外では変更しない。
- 書き込みの持ち主を分けて、スマホでの編集と `/ingest` が衝突しにくくする。

### 3.4 index.json
`build-index.mjs` が notes と state を結合して生成する。アプリは原則これ1ファイルを読む。

```json
{
  "generatedAt": "...",
  "genres": [ ... ],
  "notes": [ { "id", "title", "oneliner", "genre", "tags", "type", "priority",
               "status", "verification", "sources", "related", "createdAt",
               "updatedAt", "body" } ],
  "inboxCount": 3
}
```
- 目安で1000件・数MB程度まではこの方式でよい。超えたら `body` を分割読み込みにする。

### 3.5 ジャンル初期案（`genres.json`）

| id | 名前 | 主な内容 |
|---|---|---|
| basics | 基礎・設計 | エージェントの基本構造、設計原則 |
| context | Context・プロンプト | コンテキストエンジニアリング、プロンプト、キャッシュ |
| skills | Skills | SKILL.md、スキル集 |
| mcp-tools | MCP・ツール | MCP サーバー、ツール設計 |
| multi-agent | Subagent・並列 | サブエージェント、並列実行、Worktree |
| harness | Harness・ワークフロー | 開発フロー、Hooks、長時間実行、自動化 |
| evals | Evals・検証 | 評価、ベンチマーク、テスト |
| models-api | モデル・API | モデルの特性、API、SDK、料金 |
| tools-products | ツール・製品 | Claude Code / Codex 等の機能紹介・Tips |
| applications | 活用事例 | ゲーム・動画・Web など分野別の実践 |
| research | 論文・研究 | 論文・プレプリント |
| other | その他 | 上記に入らないもの |

- ノート1件につきジャンルは1つ。横断的な分類はタグで表す。
- 新しいジャンルが必要だと判断したら、Claude は勝手に追加せず `/ingest` の報告で提案する。

### 3.6 タグ辞書（`tags.json`）
```json
{ "subagent": { "aliases": ["sub-agent", "サブエージェント", "subagents"] } }
```
Claude は新しいタグを付ける前に辞書を引き、別名なら正規名に揃える。

---

## 4. `/ingest` の処理手順

Claude Code で `knowledge_lake_data` を開いて実行する。

1. `git pull --rebase`
2. `inbox/` の全件を古い順に処理する
3. **URLの正規化**
   - `utm_*` などの追跡パラメータを削除、`twitter.com` → `x.com`、`youtu.be` → `youtube.com/watch?v=` に統一
   - 既存ノートの `sources` に同じ URL があれば、メモだけ追記して inbox から削除（重複①）
4. **本文の取得**
   1. WebFetch で取得
   2. 失敗、またはログインが必要なページ（X など）は Claude in Chrome で読む
   3. 投稿内に元記事・GitHub・論文へのリンクがあれば、それも読む（一次情報を `role: primary` として追加）
   4. どれも失敗したら、一言メモと URL から作成して `verification: unverified` にする。`attempts` を増やし、3回失敗するまでは inbox に残して次回再挑戦する
5. **内容の重複判定**（重複②）
   - タイトル・一次情報 URL・タグから既存ノートの候補を絞り、内容を比べる
   - 同じものを扱っていれば**既存ノートに統合**する（出典の追加と要約の更新）。新しいノートは作らない
   - 取り込んで要約が一番良くなる方を残す。統合で消えたノートの id は `state.json` の値を引き継ぐ
6. **ノートの作成**：1行説明・要約・要点・試すこと・注意点・ジャンル・タグ・種類・優先度の提案
7. **関連付け**：関連の強い既存ノートを最大5件まで選び、理由つきで**双方向に**記録する
8. inbox の処理済みファイルを削除する（git の履歴に残る）
9. `node scripts/build-index.mjs` で index.json を再生成する
10. commit・push し、報告する：新規 n 件、統合 n 件、未確認 n 件、ジャンル追加の提案

### 優先度の基準（Claude が提案するときの目安）
- **S**：一次情報で実務への効果が大きい／基礎として必読
- **A**：有用だが、条件付きか二次情報
- **B**：参考程度、または検証が不十分

---

## 5. アプリ画面（PWA）

| 画面 | 内容 |
|---|---|
| 一覧 | 検索（タイトル・1行説明・タグ・本文）。ジャンル・タグ・状態・優先度で絞り込み。追加日・更新日・優先度で並び替え。カードにはタイトル・1行説明・ジャンル色・優先度・状態・未確認の印 |
| 詳細 | 要約（Markdown表示）、出典リンク、関連ノート（理由つき、タップで移動）。状態・優先度・メモを編集 |
| グラフ | ノード＝ノート（色＝ジャンル、大きさ＝関連数）、線＝関連。タグをハブノードとして表示するか切替可。ジャンルで絞り込み、選んだノードの近くだけ強調表示、タップで詳細へ |
| 追加 | URL・一言メモを入力して保存（inbox に1ファイル作成）。共有メニューから開いたときは、渡されたテキストから URL を自動で抜き出す。オフライン時は端末に保留し、通信が戻ったら送る |
| 受け箱 | 未処理の件数と一覧、3回失敗した要確認アイテム |
| 設定 | トークン、データリポジトリ名、表示テーマ |

### 技術選定
PC の Node が v14 で最近のビルドツール（Vite など）が動かないため、**ビルド不要の素の JavaScript（ES モジュール）**で作る。
リポジトリのファイルがそのまま GitHub Pages で配信される。

- 画面：素の JS（`js/`）。ルーティングは `#/...` のハッシュ方式
- Markdown：`marked` + `DOMPurify`（`vendor/` にバージョン固定で同梱）
- PWA：手書きの `manifest.webmanifest`（`share_target` で Android の共有メニューに出す）と `sw.js`
- グラフ（P2）：`force-graph` を `vendor/` に同梱予定
- デプロイ：GitHub Pages（main ブランチのルートを配信）
- ローカル確認：`node tools/dev-server.mjs` → http://localhost:5173/ 。設定で「ローカル」を選ぶと隣の `knowledge_lake_data` をトークン無しで表示できる

---

## 6. 開発ステップ

| 段階 | 内容 | 終わったら何ができるか |
|---|---|---|
| **P1** | データリポジトリ作成、`/ingest`、`build-index.mjs`、アプリ（設定・一覧・詳細・追加＋共有メニュー）、Pages への公開 | スマホから送る → 家で処理 → スマホ/PCで読む、が一周する |
| **P2** | グラフ画面、状態・優先度・メモの編集、受け箱画面 | Obsidian 風に関係をたどれる。学習管理ができる |
| **P3** | `/tidy`（全体の見直し：重複の再検出、タグの整理、ジャンルの再分類）、オフライン保留、統計 | 件数が増えても整理された状態を保てる |

---

## 7. 補足

- seed アイテムのうち、根拠区分が「索引」「公式索引」の 55 件は URL が資料そのものではなく「見つけたまとめページ」。
  URL では統合せず、`/ingest` で一次情報を検索して差し替える（`urlIsIndex: true`）。
- `role` に `index`（まとめページ）を追加した。
