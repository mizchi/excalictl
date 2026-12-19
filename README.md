# excalictl

SVG と Excalidraw の図を検査して、要素 ID ごとに編集するローカル CLI と Node.js ライブラリ。人が調整した箱を固定し、追加した箱だけを配置できる。実験段階のため、原稿は手元に残す。

## 手元で試す

Node.js 24.11 以上、pnpm 12、just を使う。初回の `just setup` で依存と Playwright の Chromium を用意し、配布用のファイルをビルドする。以降はリポジトリのルートで実行する。

```sh
just setup
just cli patch examples/service.svg examples/change.json patched.svg --strict
just cli convert patched.svg review.excalidraw
just cli lint review.excalidraw --strict
```

[注文処理の図](examples/service.svg) に [3 操作](examples/change.json) を適用する。API を右へ 40px 動かすと、API の 72px 下にある監査ログも動く。DB の位置を固定したままラベルを PostgreSQL に変更し、途中に Redis を挿入する。保存先が既に存在する場合は中止する。

```json
[
  ["move", "api", 40, 0],
  ["text", "db", "PostgreSQL"],
  ["insert", "api->db", "cache", "Redis"]
]
```

## CLI

| 操作                               | 振る舞い                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `lint IN` または `validate IN`     | 変換と SDK での読み戻しを行い、文字・両端の接続・画像・警告と ID を JSON で返す                                  |
| `convert IN OUT`                   | シーン入り SVG か Excalidraw JSON を作る。単純な有向グラフは .mmd / .d2 への書き出しも可能。配置や書式は失われる |
| `edit IN OUT --text 'id=文字'`     | 1 行の文字を変更し表示とシーンを再生成する                                                                       |
| `patch IN OPS.json OUT`            | 通常 SVG は原本の該当箇所を編集し SVG として保存。シーン入り SVG と .excalidraw はシーンを更新して再描画する     |
| `layout IN OUT.svg`                | 原本の相対配置を解決し、箱と辺の座標を反映する                                                                   |
| `sync ORIGINAL.svg EDITED OUT.svg` | GUI で変更した矩形の移動と改名を元の SVG に戻す。標準出力の ops を patch で再利用できる                          |
| `diff BASE NEXT`                   | シーンを要素 ID ごとに比較。時刻、乱数、文字数に伴う中央揃えの変化を除外する                                     |
| `merge BASE LEFT RIGHT OUT`        | 3 つのシーンを属性単位でマージ。競合する変更があれば終了コード 1 で中止する                                      |

通常の警告は標準エラーと出力 JSON の `warnings` に出る。`--strict` は警告が1件でもあれば保存せず終了コード 1 で止まる。変換後の図で警告が消えても、変換前の書式は戻らない。

### 人が編集した結果を原稿へ戻す

`review.excalidraw` を Excalidraw で開き、箱の移動や改名をして `edited.excalidraw` に保存する。

```sh
just cli diff review.excalidraw edited.excalidraw
just cli sync patched.svg edited.excalidraw updated.svg
```

最初に変換した原稿を指定する。原稿に反映した図を再変換して照合し、色変更や削除など再現できない変更があれば保存を止める。移動した箱の矢印は経路を再計算することがある。複雑な編集を残すときは `convert edited.excalidraw updated.svg` でシーンごと保存する。

### パッチと配置

- `["move", id, dx, dy]` は矩形を相対移動する。制約が付いた箱を移動すると原稿に `data-fixed="true"` が付き、再配置で固定される。
- `["text", id, text]` は文字またはラベル付きの箱を指定する。XML の特殊文字は自動でエスケープする。
- `["insert", edgeId, id, text]` は既存の辺を2本に分け、その間にラベル付き矩形を追加する。
- `["add", id, text, direction, target, gap]` は指定した箱の近くに矩形を追加する。`["place", id, direction, target, gap]` は既存の矩形に同じ制約を付け直す。
- 方向は `right-of`、`left-of`、`below`、`above`。間隔は箱の端から測る。制約は SVG 原稿で保持し、ネイティブシーンには計算後の座標を渡す。

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 160">
  <rect id="api" x="20" y="40" width="120" height="56"/>
  <rect id="db" data-right-of="api" data-gap="80" width="120" height="56"/>
  <path data-edge="api->db"/>
</svg>
```

制約はルート直下の ID 付き矩形、または `g data-node="…"` 内の矩形と文字の組に指定する。1箱につき1方向。固定された箱を先に確保し、依存関係をたどって配置する。重なる場合は指定軸に直交する方向で近い空きを探す。循環や不明な参照は拒否する。既存の viewBox は必要に応じて拡張する。障害物を避けた配線、文字の自動折り返し、任意のグループの移動は扱わない。

## 入力と保持範囲

- 原本の編集では DOM で構造を確認し、変更した属性値と文字列だけを原文に書き戻す。操作を空配列にすると同形式でバイト列が一致する。UTF-8 の BOM、改行、コメント、引用符も保持する。通常の SVG 原稿とシーン入り SVG は別扱いで、後者の変更時には SDK が全体を再生成する。
- 原本の保持範囲には一部の CSS、グラデーション、ローカル参照も含む。変換の範囲はこれより狭い。変換には単色の基本図形、文字、線、単一パス、平行移動を使う。未対応の要素、スクリプト、イベント、外部参照は拒否する。検査はこの編集経路専用で、任意のページへの埋め込み用サニタイザーには使えない。
- `--profile compact` は [簡略原稿](examples/loop.compact.svg) 用。ID 付き text を中心座標指定の箱に変え、data-edge の端点を求める。ID のない text は独立した注記になる。
- `--profile import` は変換時のみに使う。特定の Mermaid、D2、Vega の生成 SVG やアイコンを対象とする。パスの近似、グループの展開、追従しない辺や PNG 化は警告を確認する。
- 入力・出力と展開後のシーンは各 2 MiB まで。編集対象は500要素、パッチは250操作まで。Excalidraw 0.18.1 で検証した。

## Node.js API

```ts
import { readFileSync } from "node:fs";
import { openEditor, type Operation } from "excalictl";

const editor = await openEditor();
try {
  const source = readFileSync("examples/service.svg", "utf8");
  const ops: Operation[] = [["move", "api", 40, 0]];
  const { svg, warnings } = await editor.patch(source, ops);
  console.log(warnings, await editor.lint(svg));
} finally {
  await editor.close();
}
```

同じ editor を複数の図で再利用できる。ライブラリは結果と警告を返す。書き込み可否は呼び出し元が決める。[公開 API の型](src/types.ts) は実装と共有している。`patch` は入力の種類に応じて `SourceResult` か `Result` を返す。元の SVG の座標を読むときは `"boxes" in result`、シーンの要素を読むときは `"elements" in result` で判別する。

## 開発と検証

```sh
just check
just typecheck
just test
just build
just mutate
```

- `just check` は [Vite+ の `vp check`](https://viteplus.dev/guide/check) で書式、lint、型を検査する。型検査だけなら `just typecheck`（`pnpm run typecheck`）を使う。どちらも Vite+ 同梱の tsrs で、実装と [公開 API の型テスト](test/api.mts) を検査する。
- `just test` は `vp test run` で単体テストと Chromium・CLI の結合テストを実行する。
- `just build` は `vp pack` で実装と型宣言を `dist/` に生成する。配布用のアーカイブは `pnpm pack` で作る。チェックアウトから開発中の CLI を試すときは `just cli` を使う。
- `just mutate` は [mizchi/mutator](https://github.com/mizchi/mutator) と Vite+ を使い、[対象の設定](mutator.config.ts) にある配置、シーン検査、差分とマージ、Mermaid / D2 への書き出しを検査する。変異の型検査にも tsrs を使う。各変異は [単体テスト](vitest.mutation.ts) に直接読み込ませる。別プロセスの CLI と Chromium 内の SDK・SVG 処理はこのスコアに含まない。

```sh
just mutate --include src/layout.ts
just mutate --since main
```

最初のコマンドは配置だけを対象にする。次のコマンドは `main` との差分に絞る。結果は `.mutator/report/index.html` と `.mutator/report/mutation.json` に保存される。`Survived` は変異を検出できなかった箇所、`NoCoverage` はテストで実行されなかった箇所を示す。型検査で不成立になった `CompileError` はスコアの分母に含まれない。

### GitHub Actions

[CI](.github/workflows/ci.yml) は PR、`main` への push、手動実行で動く。Vite+ の検査・Chromium を使うテスト・ビルド後の CLI による簡略原稿の検査と並行して、Mutator を実行する。

PR ではベースコミットとの差分と、変更したテストが対象にするコードを調べる。`main` への push と手動実行では設定済みの 4 モジュールをすべて調べる。未検出の変異は警告として扱う。実行結果の `mutation-report` から HTML と JSON を 14 日間ダウンロードできる。
