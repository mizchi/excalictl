# excalictl の開発に参加する

[English](CONTRIBUTING.md) · **日本語** · [README](README.ja.md) · [CLI ガイド](docs/cli.ja.md)

- **不具合の報告**は [Issues](https://github.com/mizchi/excalictl/issues) へ。たとえば矢印の接続が外れる場合、再現に必要な最小の SVG または `.excalidraw`、実行したコマンド、期待した接続、実際の JSON 出力を添える。機密情報やローカルエディタの URL は取り除く。CLI と Node.js のバージョン、OS も記載する。
- **機能の提案**で SVG の対応範囲や情報の欠落を知らせる方法を変えたい場合は、issue に入力例と往復変換で残したい属性を書く。
- **修正の提出**には `main` 宛ての [プルリクエスト](https://github.com/mizchi/excalictl/pulls) を使う。要素 ID の保持など、対象が明確な修正は直接 PR にできる。再現例、修正後の挙動、確認に使ったコマンドを添える。

## リポジトリで試す

Node.js 24.11 以上、pnpm 12（[package.json](https://github.com/mizchi/excalictl/blob/main/package.json) の `packageManager` を参照）、[just](https://github.com/casey/just) を使う。リポジトリのルートで次のコマンドを実行する。

```sh
just setup
just check
pnpm exec vp test run test/command.test.ts
just cli lint examples/loop.compact.svg --profile compact --visual --strict
```

`just setup` はロックファイルに従って依存関係と Playwright の Chromium をインストールし、配布用のファイルをビルドする。最初は CLI の引数処理に絞ってテストできる。`just cli` は `PATH` 上に別のバージョンがあっても、手元の `src/cli.mjs` を実行する。最後の例では編集可能な要素 21 件、保持した接続 6 本、警告 0 件になる。ビルド後の CLI は `just build` のあとに `node dist/cli.js` で試せる。

## 変更に合わせて検証する

| 変更箇所                           | 検証方法                                                                                                                                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 書式・lint・型                     | `just check` で [Vite+](https://viteplus.dev/guide/check) を実行する。型検査のみなら `just typecheck`。どちらも同梱の tsrs で実装と [API の型テスト](https://github.com/mizchi/excalictl/blob/main/test/api.mts) を検査する。 |
| CLI・変換・エディタ                | `just test` で単体テストと結合テストを実行する。不具合の修正には要素 ID、接続、警告、出力ファイルの有無など、利用者から観測できる挙動の回帰テストを添える。                                                                   |
| 描画・配置                         | `just visual` ですべての作例の SVG を変換し、比較ページを vlmkit で検査する。`test-results/visual/index.html` と幅 1280 px・375 px の画像を確認する。見た目が変わる場合は変更前後の画像を添える。                             |
| スライド・アイコン・ライブラリ素材 | `just slides` と `just icons` で `test-results/slides/` と `test-results/icons/` を再生成する。配置の検査とファイル形式は[作図例](docs/examples.ja.md)を参照。                                                                |
| 配布物・スキル                     | `just build` で `dist/` に JavaScript と型宣言を生成する。`npm pack --dry-run --ignore-scripts` でファイル一覧を調べ、`npm pack` で作ったアーカイブを別のプロジェクトで試す。                                                 |
| ドキュメント                       | 英語版と日本語版の対応するページを更新する。変更した例を指定のディレクトリから実行し、両言語のリンクを確認する。                                                                                                              |

作例の原稿は `examples/` に置く。`dist/` のビルド結果や `test-results/`、`.mutator/` のレポートはローカルで生成する。各タスクは [justfile](https://github.com/mizchi/excalictl/blob/main/justfile) に定義している。

### 原稿の編集を試す

新しいチェックアウトで次の操作を試す。保存先がすでに存在する場合は中止する。

```sh
just cli patch examples/service.svg examples/change.json patched.svg --strict &&
  just cli convert patched.svg service.excalidraw &&
  just cli lint service.excalidraw --strict
```

[注文処理の図](examples/service.svg) に [3 操作](examples/change.json) を適用する。API を右へ 40 px 動かすと、API の 72 px 下にある監査ログも動く。DB の位置を固定したままラベルを PostgreSQL に変更し、途中に Redis を挿入する。

### ミューテーションテスト

```sh
just mutate
just mutate --include src/layout.ts
just mutate --since main
```

最初のコマンドは[設定したモジュール](https://github.com/mizchi/excalictl/blob/main/mutator.config.ts)が対象。次の 2 つはそれぞれ配置のみ、`main` との差分のみに絞る。[Mutator](https://github.com/mizchi/mutator) は tsrs で変異の型を検査し、[単体テスト](https://github.com/mizchi/excalictl/blob/main/vitest.mutation.ts)に直接読み込ませる。別プロセスでの CLI 実行や Chromium 内でのみ動く処理はスコアに含まない。

結果は `.mutator/report/index.html` と `.mutator/report/mutation.json` で確認する。`Survived` は変異を検出できなかった箇所、`NoCoverage` はテストで実行されなかった箇所を示す。型検査で不成立になった `CompileError` はスコアの分母に含まれない。

## CI とレビュー

[CI](https://github.com/mizchi/excalictl/blob/main/.github/workflows/ci.yml) は PR、`main` への push、手動実行で動く。ビルド、CLI の JSON 出力、TypeScript の作例、描画を検査する。[GUI テスト](https://github.com/mizchi/excalictl/blob/main/test/diagram.integration.test.ts) は Excalidraw JSON とシーン入り SVG の読み込み・保存の全 4 通りで、改名、ドラッグ、接続、グループ、重なり順、曲線、筆圧、原稿への同期を確認する。

ミューテーションテストは、PR では差分と変更したテストが対象にするモジュールを調べる。`main` への push では設定済みのモジュールをすべて調べる。未検出の変異は警告として扱う。実行結果の `visual-examples`、`slide-examples`、`icon-examples`、`mutation-report` は 14 日間ダウンロードできる。

## npm への公開

メンテナーは `package.json` のバージョンを更新し、`.github/releases/v<version>.md` に使用例と移行時の注意点を書く。タグを含む全履歴がある環境で [git-cliff](https://git-cliff.org) を使って `just changelog` を実行する。生成した[変更履歴](CHANGELOG.md)を差分と照合し、貢献者の表記を確認してからリリース PR を `main` にマージする。

```sh
just check
just test
just visual
npm pack --dry-run --ignore-scripts
```

CI が通ったコミットに `package.json` と一致する `v<version>` タグを付けて push する。[release.yml](https://github.com/mizchi/excalictl/blob/main/.github/workflows/release.yml) はバージョン照合、検査とテスト、アーカイブ作成、ビルドした CLI とギャラリーの検査を行う。npm の Trusted Publisher に登録した `mizchi/excalictl` のこのワークフローのうち、公開ジョブだけが OIDC で検査済みアーカイブを公開する。

公開前に概要と変更履歴の該当箇所を確認し、npm への公開後に別のジョブがその内容で GitHub Release を作成する。通常版は `latest`、プレリリース版は `next` を更新する。`npm view excalictl dist-tags --json` でタグを確認し、新しいプロジェクトに公開版をインストールして[クイックスタート](README.ja.md#クイックスタート)を試す。
