---
name: pre-pr-check
description: Retraceline で push する前、PR を作るか更新する前、「CI が通るか確かめて」と言われたときに使う。CI と同じ整形、lint、型検査、テスト、ビルド、E2E を手元で実行し、前の PR の状態も確かめる手順。
---

# PR 提出前の検査

CI の内容は `.github/workflows/ci.yml` が正。ここと食い違っていたら、CI に合わせ、この文書も直す。

## 1. 前の PR の状態を確かめる

同じブランチの前の PR が、レビューの途中でマージされていることがある。push の直前に確かめる。

```sh
git fetch origin main
gh api -X GET repos/kocya-dev-org/Retraceline/pulls \
  -f state=all -f head="kocya-dev-org:$(git branch --show-current)" \
  --jq '.[] | "#\(.number) \(.state) merged=\(.merged_at) \(.title)"'
git log --oneline origin/main..HEAD
```

- **開いている**: そのまま push する。
- **マージ済み**: 最新の `origin/main` からブランチを作り直し、まだ入っていないコミットだけを載せて、新しい PR にする。
- **マージの後に指摘が届いていた**: 次の PR で直す。元の指摘には、どの PR で直したかを返信する。

## 2. 検査する

最後の編集の後に実行する。直したら、失敗した検査をやり直す。小さな修正の後に lint を省いて、CI で失敗したことがある。

```sh
npm ci                # node_modules がないか、package-lock.json が変わったとき
npm run format        # 整形して書き換える
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # Chromium がないとき
npm run e2e -- --forbid-only      # build の後。CI と同じく test.only を失敗にする
```

`format:check`、`lint`、`typecheck`、`test` は互いに影響しないので、同時に実行してよい。

次のものを変えたら、形式検証も実行する。ほかの変更では CI に任せてよい。

- `src/sync/engine.ts`、`src/db/schema.ts`、`src/domain/timestamp.ts`
- `spec/sync.md`、`formal/`、`@informalsystems/quint` の版

```sh
npm run formal:model    # Java 17 以上。約1分半
npm run formal:replay   # 約30秒
```

### E2E の注意

- Playwright の版に合う Chromium を入れられない環境では、`CHROMIUM_PATH` に実行ファイルを指定する。Claude Code のクラウド環境では `CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -- --forbid-only` とする。
- ポート 4173 で別のサーバーが動いていると、手元ではそれを使う。別の作業フォルダのものが残っていないか確かめる。
- 失敗したら、待ち時間を足して隠さず、原因を調べる。CI では1回だけ再試行するため、手元で不安定なテストは CI で見逃される。

## 3. 差分を見直す

- `git status` と `git diff origin/main...HEAD` で、無関係な変更、一時的なテストや画像、PAT などの秘密が入っていないことを確かめる。
- コマンドや設定を変えたら `README.md` を、同期の動作を変えたら `spec/sync.md` も直したことを確かめる。
- IndexedDB の索引を変えたら、Dexie の `version` を上げ、以前の版のデータを引き継ぐテストがあることを確かめる。例は `src/db/projects.test.ts` にある。

## 4. PR を書く

日本語で、これまでの PR と同じ見出しを使う。

- 冒頭の1〜3文: 何ができるようになるか、何が直るか
- `## 変更内容`
- `## 見てほしい点`: 数え方や仕様の判断など、利用者が決めること。なければ省く
- `## 確認したこと`: 実行した検査と件数。件数は今回の出力から写す
- `## まだ確認していないこと`: 本物の GitHub API、特定の画面幅など。なければ省く

## 5. 提出した後

- CI の `check`、`formal-model`、`formal-replay` がすべて通ることを確かめる。
- CodeRabbit が「Review limit reached」と返したときは、レビューされていない。「指摘なし」と扱わない。
- マージは利用者が行う。`main` に入ると、検査の後にそのまま公開される。
