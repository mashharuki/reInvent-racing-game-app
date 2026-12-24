# reInvent-racing-game-app

[re:Invent Racing Demo](https://builder.aws.com/content/3NjwhxgQOmKi6FPNndkLbkk9ziV/hands-on-build-the-reinvent-racing-demo-with-aws-amplify-gen-3-and-claude-code) を AWS Amplify Gen 3 で作った練習用アプリ（AmpRacer）。

- Next.js 16（App Router）の2Dレーシングゲーム。3コース（Amplify / Lambda Sprint / S3 Bucket）
- 周回タイムと走行軌跡を Amplify の Postgres に保存し、上位3人をゴーストとして再生
- メールアドレスとパスワードでサインイン。サインアップは招待制（`disableSignUp`）
- 観戦（ランキングとゴースト）は未サインインでも可能

## 必要なもの

- [Bun](https://bun.sh) 1.3 以上（パッケージマネージャ兼タスクランナー）
- Node.js 22.12 以上（Next.js と Amplify の SDK が使う）
- AWS CLI 2.36 以上（`aws amplifygen3 help` が動くこと）
- Docker（ローカルのバックエンド用）

## ローカルで動かす（AWS アカウント不要）

```bash
bun install
aws amplifygen3 local run          # バックエンドと dev サーバーを起動（http://localhost:3000）
```

サインアップは無効なので、ユーザーは CLI で作る。

```bash
printf %s "<パスワード>" | aws amplifygen3 local backend user create --email you@example.com --name you --email-verified
```

確認メールやパスワード再設定メールは Mailpit（http://localhost:8025）に届く。止めるときは `aws amplifygen3 local stop`（データは残る）。

## 操作

| キー      | 動作                                                        |
| --------- | ----------------------------------------------------------- |
| ↑ / W     | アクセル（最初に押した時点でタイマー開始）                  |
| ↓ / S     | ブレーキ                                                    |
| ← → / A D | ステア                                                      |
| R         | リスタート                                                  |
| [ ]       | コース切り替え（`?circuit=amplify\|lambda\|s3` でも指定可） |

## データとアクセス制御

`migrations/` に SQL がある。

- `lap_times`: サインイン中の本人だけが自分の行を読み書きできる（行レベルセキュリティ）
- `top_laps(circuit, limit)`: 各プレイヤーのベストラップだけを返す公開関数。軌跡は上位3件のみ返す

## 開発用チェック

| コマンド            | 内容                                                          |
| ------------------- | ------------------------------------------------------------- |
| `bun run lint`      | Biome の lint と書式チェック（`bun run lint:fix` で自動修正） |
| `bun run typecheck` | TypeScript の型チェック                                       |
| `bun run knip`      | 使われていないファイル・export・依存の検出                    |
| `bun run dup`       | jscpd によるコピー&ペーストの検出                             |
| `bun run check`     | 上の4つをまとめて実行                                         |

## AWS へのデプロイ

```bash
aws login
bun run build                      # 先にローカルでビルドが通ることを確認
aws amplifygen3 deploy             # preview 環境
aws amplifygen3 deploy --env production
```

`amplify.jsonc` のビルド設定は `bun install --frozen-lockfile` と `bunx @aws-amplifygen3/adapter-nextjs` にしてある。

preview と production は別のデータベースとユーザーを持つ。デプロイ後は招待したい人を `aws amplifygen3 backend user create --env <env> ...` で作る。
