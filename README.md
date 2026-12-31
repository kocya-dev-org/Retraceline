# Retraceline

GitHub の Issue、PR、レビューの記録から、開発の進み方を振り返るための分析アプリです。サーバーを持たず、ブラウザだけで動きます。

公開先: https://kocya-dev-org.github.io/Retraceline/

## 開発

Node.js 22.12 以上が必要です。

```sh
npm ci
npm run dev
```

| コマンド                | 内容                                                            |
| ----------------------- | --------------------------------------------------------------- |
| `npm run format`        | oxfmt で整形する                                                |
| `npm run lint`          | oxlint で検査する                                               |
| `npm run typecheck`     | 型を検査する                                                    |
| `npm test`              | Vitest を実行する                                               |
| `npm run build`         | `dist/` に公開用のファイルを作る                                |
| `npm run e2e`           | ビルド結果を Playwright で検証する。先に `npm run build` が必要 |
| `npm run formal:model`  | 同期のモデルを Quint で検査する。Java 17 以上が必要             |
| `npm run formal:replay` | モデルが作った手順を実装で再生する                              |

同期の仕様は [spec/sync.md](spec/sync.md) にあります。

E2E の初回は `npx playwright install chromium` でブラウザを入れます。手元の Chromium を使うときは `CHROMIUM_PATH` に実行ファイルのパスを指定します。

## 公開

`main` に取り込まれると、CI の検査がすべて通った後に GitHub Pages へ公開します。リポジトリの Settings > Pages で、Source を「GitHub Actions」にしておく必要があります。
