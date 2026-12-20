# CLI ガイド

[English](cli.md) · **日本語** · [README](../README.ja.md) · [作図例](examples.ja.md) · [Node.js API](api.ja.md) · [開発に参加する](../CONTRIBUTING.ja.md)

[インストール](../README.ja.md#インストール)後、プロジェクトのルートで実行する。例では `node_modules/.bin` が `PATH` に含まれていることを想定する。

[AI への指示例](#ai-への指示例) · [コマンド一覧](#コマンド一覧) · [ローカル編集](#ローカルでプレビュー編集する) · [描画の検査](#描画の崩れを検査する) · [JSON 出力](#ai-エージェントや-explainer-から呼ぶ) · [配置](#パッチと配置) · [入力と保持範囲](#入力と保持範囲)

## AI への指示例

> `excalictl` で `order.compact.svg` を検査し、注文 API と DB の間に Redis を追加してください。元の箱の位置と ID は保ち、更新後の SVG 原稿と Excalidraw で編集できる図を別ファイルで保存してください。変換前後に `--visual --strict` で文字の重なりや見切れを調べ、警告が出たら作業を止めて対象の要素と理由を教えてください。

### 1. 原稿を検査して矢印の ID を調べる

新しく図を作るときは、AI に次のような簡略原稿を書かせる。この例を `order.compact.svg` に保存する。`--profile compact` を指定すると、ID 付きの `text` は `x` と `y` を中心とする箱になり、`data-edge` から矢印の両端が決まる。箱と矢印を表示するには変換後の図を開く。

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <text id="api" x="120" y="60">注文 API</text>
  <text id="db" x="680" y="60">DB</text>
  <path data-edge="api->db"/>
</svg>
```

```sh
excalictl lint order.compact.svg --profile compact --visual --strict
```

`lint` は Excalidraw に変換して読み戻し、編集可能な要素と接続を調べる。この例では `quality.editable` は 5（箱 2、ラベル 2、矢印 1）。`elements` から矢印の ID `api->db` を取得できる。

### 2. Redis を挿入して Excalidraw に渡す

`patch` に JSON の操作列を標準入力から渡す。更新した原稿を `cached.compact.svg` に保存し、成功したら `review.excalidraw` に変換する。

```sh
printf '%s\n' '[["insert", "api->db", "cache", "Redis"]]' |
  excalictl patch order.compact.svg - cached.compact.svg --profile compact --strict &&
  excalictl convert cached.compact.svg review.excalidraw --profile compact --visual --strict
```

`convert` の結果で `quality.connections.retained` が 2、`elements` に `api->cache` と `cache->db` があれば、両方の矢印がつながっている。

**`--strict` は警告が 1 件でもあれば、そのコマンドの出力ファイルを作らずに止まる。** AI は `warnings` を読んで、失われる情報を人に伝える。

### 3. 人の編集を原稿に戻す

```sh
excalictl open review.excalidraw --local
```

「編集」で DB のラベルを PostgreSQL に変更し、「.excalidraw 保存」を押す。`review.edited.excalidraw` を作業ディレクトリに置き、サーバーを Ctrl+C で止める。AI は `diff` で変更を確認し、`sync` で反映する。`sync` の第 1 引数には、人に渡した図の変換元 `cached.compact.svg` を使う。

```sh
excalictl diff review.excalidraw review.edited.excalidraw &&
  excalictl sync cached.compact.svg review.edited.excalidraw updated.compact.svg --profile compact --strict &&
  excalictl convert updated.compact.svg updated.svg --profile compact --visual --strict
```

改名だけなら `sync` の `ops` は `[["text", "db", "PostgreSQL"]]` になる。次の編集には `updated.compact.svg` を、スライドには `updated.svg` を使う。

`sync` は矩形の移動と文字の変更に対応する。移動に伴って矢印の経路を再計算する場合は警告する。色の変更や図形の削除など原稿で再現できない編集があれば保存を中止する。その場合は `review.edited.excalidraw` を残すか、`excalictl convert review.edited.excalidraw review.edited.svg` でシーンごと保存する。

## コマンド一覧

`IN` は入力、`OUT` は新しい出力先。`convert` は拡張子が `.svg` ならシーン入り SVG、`.excalidraw` なら Excalidraw の JSON を作る。原稿と人が編集したファイルはそれぞれ手元に残しておく。

| 操作                               | 振る舞い                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `icons QUERY`                      | 同梱のセットから名前を部分一致で検索し、`icons` に候補を返す。Chromium は起動しない                              |
| `open [IN]`                        | 既定のブラウザで Excalidraw を開く。入力を指定すると検証後の図を渡す                                             |
| `icons [QUERY] --library FILE`     | ローカルの .excalidrawlib で ID と表示名を検索する。検索語の省略で全件を返す                                     |
| `lint IN` または `validate IN`     | 変換と SDK での読み戻しを行い、文字・両端の接続・画像・警告と ID を JSON で返す                                  |
| `convert IN OUT`                   | シーン入り SVG か Excalidraw JSON を作る。単純な有向グラフは .mmd / .d2 への書き出しも可能。配置や書式は失われる |
| `convert IN OUT.svg --plain`       | 埋め込みシーンのない SVG に戻し、再び変換できることを確かめてから保存する                                        |
| `edit IN OUT --text 'id=文字'`     | 1 行の文字を変更し表示とシーンを再生成する                                                                       |
| `patch IN OPS.json OUT`            | 通常 SVG は原本の該当箇所を編集し SVG として保存。シーン入り SVG と .excalidraw はシーンを更新して再描画する     |
| `layout IN OUT.svg`                | 原本の相対配置を解決し、箱と辺の座標を反映する                                                                   |
| `sync ORIGINAL.svg EDITED OUT.svg` | GUI で変更した矩形の移動と改名を元の SVG に戻す。標準出力の ops を patch で再利用できる                          |
| `diff BASE NEXT`                   | シーンを要素 ID ごとに比較。時刻、乱数、文字数に伴う中央揃えの変化を除外する                                     |
| `merge BASE LEFT RIGHT OUT`        | 3 つのシーンを属性単位でマージ。競合する変更があれば終了コード 1 で中止する                                      |

### ローカルでプレビュー・編集する

```sh
# 同梱の図を開く
excalictl open node_modules/excalictl/examples/loop.compact.svg --profile compact --local

# 空のキャンバスから描く
excalictl --local

# 変換結果をファイルに保存してから開く
excalictl convert input.svg input.excalidraw --local --visual
```

図を指定するとプレビューで開く。「編集」に切り替えて図形を動かしたり、ラベルをダブルクリックして書き換えたりできる。「プレビュー」に戻すと図全体が画面に収まる。保存はブラウザのダウンロード機能を使う。原稿や変換結果は上書きしない。

- 「SVG 保存」はシーン入りの `*.edited.svg` を作る。「.excalidraw 保存」または Ctrl / ⌘ + S は `*.edited.excalidraw` を作る。どちらも `diff` や `sync` の入力に使える。
- 保存時に CLI が再読込を検証する。`--visual` で起動した場合は描画も検査する。保存時に警告が出たら内容を確認する。`--strict` では警告があれば保存を中止する。
- 検証に失敗したときや CLI を先に終了したときは「未検証のコピーを退避」で `*.backup.excalidraw` を手元に残せる。退避した図が CLI の対応範囲を超えている場合は、Excalidraw で開いて修正する。

サーバーは `127.0.0.1` にだけ接続を受け付け、図、エディタ、フォントをローカルで配信する。図のデータは URL に含めない。自動保存は行わない。**再読み込みや終了の前に保存**し、ターミナルで Ctrl+C を押してサーバーを止める。

explainer などからは `excalictl open review.svg --local --no-open` を使う。標準出力の JSON から `localUrl` を読み、必要な間だけ子プロセスを維持する。URL を知っている同じ端末のプロセスは図を読めるので、URL の共有は避ける。`--no-open` を省くと既定のブラウザを起動して `opened: "local"` を返す。`--local` と `--open` は併用できない。

### 公式サイトで編集する

```sh
excalictl --open
excalictl open review.excalidraw
excalictl convert node_modules/excalictl/examples/loop.compact.svg review.svg --profile compact --strict --open
```

`--open` 単独で [Excalidraw](https://excalidraw.com/) を開く。`open IN` はファイルを作らずに図を開く。`convert`、`edit`、`merge` に `--open` を付けると保存後に開く。`lint` と `validate` でも検査後に開ける。`--strict` で警告が出たときや保存に失敗したときは開かない。編集後はブラウザで別途保存する。

図を開くときは [Excalidraw の読み込み処理](https://github.com/excalidraw/excalidraw/blob/master/excalidraw-app/App.tsx) に合わせて URL の `#url=` 以降に JSON を含める。CLI は共有用サーバーに図をアップロードしない。サイト上のスクリプトは図を読み取れる。URL はブラウザ履歴やプロセスの引数に残る可能性があるため、機密図には使わない。

成功時の `opened` はサイトのみなら `site`、図付きなら `scene`。OS の起動コマンドが成功したことを示す。図が大きくて URL が長すぎる場合やブラウザ側で読み込めない場合は、保存した .excalidraw またはシーン入り SVG をサイトにドラッグする。

### 描画の崩れを検査する

```sh
excalictl lint review.excalidraw --visual --strict
```

`--visual` は `open IN`、`lint`、`validate`、`convert`、`edit` で使える。Chromium で Excalidraw が生成した SVG を描画し、[vlmkit](https://github.com/mizchi/vlmkit) で文字の位置と背景色を検査する。変換時に指定すると保存前に検査できる。通常 SVG への書き出し（`--plain`）や Mermaid / D2 出力には使えない。

| 結果              | AI が確認すること                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `visual.textRuns` | 描画された文字列の数。文字のない図では白紙に近い出力を検査する。                                    |
| `visual.findings` | `kind` が問題の種類、`selector` が対象、`message` が理由。指摘は `warnings` にも入る。              |
| `--strict`        | 見切れや重なり、低コントラストなどの指摘があると終了コード 1 で止まる。失敗時も `visual` を読める。 |

たとえば `text-collision` は文字同士の重なり、`text-clipped` は表示領域での見切れ、`container-protrusion` はラベルが接続先の矩形からはみ出したことを示す。原稿の座標やラベルを直して再検査する。Node.js からは `editor.lint(source, { visual: true })` で同じ検査ができる。

検査対象は Excalidraw で再描画した図。文字の外接矩形と、文字を取り除いた背景の中央 1 点から判定する。回転した箱からのはみ出し、線と文字の交差、矢印の向きや色むらは見逃すことがある。最後に出力を開いて、意図した図になっているか確認する。

### AI エージェントや explainer から呼ぶ

子プロセスで `excalictl` を実行し、引数は配列で渡す。パスは呼び出し元の作業ディレクトリが基準。入力のうち 1 つを `-` にすると標準入力から UTF-8 で読める。次の例では同梱の原稿を標準入力に渡す。

```sh
excalictl validate - --profile compact --strict < node_modules/excalictl/examples/loop.compact.svg
```

ヘルプを除き、標準出力は JSON オブジェクト 1 件。人向けの診断は標準エラーに出る。TypeScript からは `import type { CliReport } from "excalictl/cli"` で応答型を使える。

| 条件         | 受け取る値                                                                                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 共通         | `schemaVersion: 1`、`ok`、`warnings: string[]`。引数解析後は `command` に呼び出したコマンド名                                            |
| 終了コード 0 | `ok: true`。検査と変換では `quality`、`fidelity`、`elements`。原稿の編集では `boxes`、同期では `ops`、差分では `changes`。保存先は `out` |
| 終了コード 1 | `ok: false` と `error.code`、`error.message`。警告で中止したときも `warnings` を取得できる                                               |

1. 終了コードと `ok` を確認する。起動失敗、JSON の欠落、未知の `schemaVersion` は失敗として扱う。
2. 成功時も `warnings` を確認する。警告で止めるには `--strict` を付ける。変換後の図を再検査しても、変換時に失われた書式は戻らない。
3. `lint` と `convert` では `quality` で文字・接続の保持数と画像の ID を確認する。`fidelity` は今回の処理の判定で、`exact` は対応範囲で警告なし、`approximate` は近似や余白の再計算などの警告あり、`rasterized` は PNG 化した要素あり。ピクセルの一致は検査しない。

失敗時は `error.code` で分岐する。`USAGE` は引数、`INPUT` は読み込み、`EDITOR` は変換用 Chromium の起動、`PROCESSING` は図の検査・変換、`STRICT` は警告による保存中止、`OUTPUT_EXISTS` は出力先の重複、`OUTPUT` はその他の書き込みエラーを示す。`OPEN` はローカルサーバーや既定のブラウザの起動失敗を示し、保存済みのファイルは残る。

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

| 入力                                     | CLI での扱い                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [簡略原稿](../examples/loop.compact.svg) | `--profile compact` を指定する。ID 付きの文字は箱に、ID のない文字は注記になる。                                         |
| [通常の SVG](../examples/service.svg)    | 原稿の文字や座標を直接変えるには `patch`、Excalidraw に渡すには `convert` を使う。                                       |
| Mermaid、D2、Vega などが出力した SVG     | `lint --profile import` で検査する。パスの近似、グループの展開、接続解除、PNG 化の警告を確認してから同じ指定で変換する。 |
| `.excalidraw`、シーン入り SVG            | Excalidraw の編集データを読み込む。編集すると SDK が図全体を再生成する。`diff` と `merge` はこの 2 形式を比較する。      |

たとえば別のツールから書き出した `diagram.svg` を使う場合、まず `lint` の `warnings` と `quality` を見る。変換による変更を許容できる場合だけ、同じプロファイルで保存する。

```sh
excalictl lint diagram.svg --profile import --visual
```

`warnings` の内容を確認してから実行する。

```sh
excalictl convert diagram.svg diagram.excalidraw --profile import --visual &&
  excalictl open diagram.excalidraw --local
```

通常 SVG の `patch` は DOM で構造を確認し、変更した属性値と文字列を原文に書き戻す。UTF-8 の BOM、改行、コメント、引用符や、一部の CSS、グラデーション、ローカル参照も保持する。空の操作列 `[]` ではバイト列が一致する。

Excalidraw への変換は、単色の基本図形、文字、線、パス、平行移動、一部の図形の回転に対応する。未対応の要素、スクリプト、イベント、外部参照は拒否する。この検査は図の編集用で、任意のページへの埋め込み用サニタイザーには使えない。

入出力と展開後のシーンはそれぞれ 2 MiB、編集対象は 500 要素、パッチは 250 操作まで。Excalidraw 0.18.1 で検証した。
