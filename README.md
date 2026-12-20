# excalictl

**AI エージェントに SVG と Excalidraw の図を作成・検査・編集させるための CLI。**

AI が短い SVG 原稿を書き、`excalictl` が箱や矢印を Excalidraw で編集できる図に変換する。人がブラウザで直したラベルや箱の位置は、元の原稿に反映できる。処理はローカルで完結し、AI の API キーは不要。

[使い方](#使い方) · [スキル](#エージェント用スキル) · [AI への指示例](#ai-への指示例) · [CLI](#cli) · [入力と保持範囲](#入力と保持範囲) · [図のパターン](#図のパターン) · [Node.js API](#nodejs-api) · [開発と検証](#開発と検証)

## 使い方

### インストール

Node.js 24.11 以上と pnpm を使う。`package.json` のあるディレクトリで、[npm パッケージ](https://www.npmjs.com/package/excalictl) と、図の検査・変換に使う Chromium をインストールする。

```sh
pnpm add -D --ignore-scripts excalictl@latest
pw=$(node -p 'require("./node_modules/excalictl/package.json").dependencies.playwright')
pnpm dlx "playwright@$pw" install chromium
export PATH="$PWD/node_modules/.bin:$PATH"
excalictl --help
```

以降の例は同じシェルで実行する。別のシェルでは `excalictl` の代わりに `pnpm exec excalictl` を使える。`--local`、`--open`、`--visual`、名前付きアイコン、`--library` は 0.1.1 以降で使える。更新時は対応する Chromium も上の手順でインストールする。

### 同梱の図を開いて編集する

まずは [レビューの流れを描いた原稿](examples/loop.compact.svg) を、スライドにも貼れる `loop.svg` に変換する。出力には Excalidraw の編集データも入る。

```sh
excalictl convert node_modules/excalictl/examples/loop.compact.svg loop.svg --profile compact --visual --strict &&
  excalictl open loop.svg --local
```

1. `convert` が返す JSON を確認する。この例では `quality.editable` が `21`、`warnings` が `[]` になる。`--visual` は文字の重なりや見切れを検査する。`--strict` を付けると、情報の欠落や描画の問題で警告が出たときに保存を中止する。
2. ブラウザで「編集」を押し、箱を動かすか、ラベルをダブルクリックして書き換える。「プレビュー」で図全体を確認する。
3. 「.excalidraw 保存」で `loop.edited.excalidraw` をダウンロードする。**自動保存はない**ので、保存を確認してからターミナルで Ctrl+C を押す。

ダウンロードしたファイルを作業ディレクトリに置き、編集後の SVG を作る。Markdown には `![レビューの流れ](loop.edited.svg)` と書いて埋め込める。ブラウザの「SVG 保存」で直接同じ名前の SVG を保存した場合は、この変換を省ける。

```sh
excalictl convert loop.edited.excalidraw loop.edited.svg --visual --strict
```

CLI は既存のファイルを上書きしない。繰り返し試すときは出力名を変える。自分の図を使う場合は[入力形式の選び方](#入力と保持範囲)、白紙から描く場合は[ローカル編集](#ローカルでプレビュー編集する)を参照。

## エージェント用スキル

`excalictl@0.1.2` から [excalictl スキル](skills/excalictl/SKILL.md) を同梱している。入力形式の選び方、変換時の警告の読み方、人の編集を原稿に戻す手順を AI に伝える。CLI を直接使う場合は設定不要。

pnpm が `excalictl` の `skills` を承認待ちと表示した場合は、`pnpm approve` で内容を確認し、使いたいスキルだけを選ぶ。Codex 用のリンクが `.agents/skills/excalictl` に作られる。

プロジェクトにスキルをコピーする場合は [skills CLI](https://github.com/vercel-labs/skills) を使う。Claude Code では `codex` を `claude-code` に替える。

```sh
pnpm dlx skills@1.11.0 add ./node_modules/excalictl/skills/excalictl --project --agent codex --copy --no-lockfile
```

コピーを更新するにはパッケージの更新後に同じコマンドを実行する。導入後、Codex の新しいセッションで次のように依頼できる。

> $excalictl を使って、注文 API から DB への流れを描いてください。編集できる SVG と原稿を残し、ラベルの重なりと矢印の接続を確認してください。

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

## CLI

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

| 入力                                  | CLI での扱い                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [簡略原稿](examples/loop.compact.svg) | `--profile compact` を指定する。ID 付きの文字は箱に、ID のない文字は注記になる。                                         |
| [通常の SVG](examples/service.svg)    | 原稿の文字や座標を直接変えるには `patch`、Excalidraw に渡すには `convert` を使う。                                       |
| Mermaid、D2、Vega などが出力した SVG  | `lint --profile import` で検査する。パスの近似、グループの展開、接続解除、PNG 化の警告を確認してから同じ指定で変換する。 |
| `.excalidraw`、シーン入り SVG         | Excalidraw の編集データを読み込む。編集すると SDK が図全体を再生成する。`diff` と `merge` はこの 2 形式を比較する。      |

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

## 図のパターン

npm パッケージには次の 8 例が入っている。たとえば分岐図は 13 要素すべてを編集できるが、フォントや矢尻の形は変わる。`lint` の `warnings` を確認し、変更を受け入れられる場合に `convert` を実行する。

```sh
excalictl lint node_modules/excalictl/examples/patterns/decision.svg
excalictl convert node_modules/excalictl/examples/patterns/decision.svg decision.excalidraw
```

| [分岐図](examples/patterns/decision.svg)                     | [シーケンス図](examples/patterns/sequence.svg)                |
| ------------------------------------------------------------ | ------------------------------------------------------------- |
| ![ひし形から2つの処理に分岐](examples/patterns/decision.svg) | ![3者のリクエストと応答](examples/patterns/sequence.svg)      |
| [集合図](examples/patterns/sets.svg)                         | [軌道図](examples/patterns/orbits.svg)                        |
| ![半透明の円を重ねた集合図](examples/patterns/sets.svg)      | ![中心を共有する回転楕円](examples/patterns/orbits.svg)       |
| [時系列グラフ](examples/patterns/series.svg)                 | [ドーナツグラフ](examples/patterns/allocation.svg)            |
| ![曲線と基準線を持つ時系列](examples/patterns/series.svg)    | ![円弧を組み合わせた構成比](examples/patterns/allocation.svg) |
| [チップと配線](examples/patterns/circuit.svg)                | [重ねたカード](examples/patterns/cards.svg)                   |
| ![個別に編集できる配線](examples/patterns/circuit.svg)       | ![回転した矩形と署名](examples/patterns/cards.svg)            |

分岐図の矢印は接続先を動かすと追従する。シーケンス図の矢印は時系列の位置を保つ独立した線。グラフは図形として編集できる。数値を変えたときの自動再計算は行わない。

### アイコンを名前で配置する

`excalictl icons database` で候補を検索する。通常の SVG 原稿と `--profile compact` では、空の `use` に `data-icon` を指定できる。次の例を `icons.source.svg` として保存する。名前は変換時にローカルで解決する。スライドに貼るのは変換後の SVG。

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <use id="db" data-icon="lucide:database" x="20" y="20" data-size="64" stroke="#194acb"/>
  <use id="cache" data-icon="logos:redis" x="160" y="20" data-size="64"/>
</svg>
```

```sh
excalictl lint icons.source.svg --visual
# 曲線の近似とロゴの PNG 化を許容できる場合に保存する
excalictl convert icons.source.svg icons.svg --visual &&
  excalictl lint icons.svg --visual --strict
```

- `id` は原稿内で一意にする。`x` と `y` は正方形の左上、`data-size` は一辺の長さ（既定 48、8〜512 px）。縦横比を保って中央に置く。1 原稿 32 個まで。外部 URL は指定できない。
- [Lucide](https://github.com/lucide-icons/lucide) は線や楕円などのグループとして編集できる。`stroke` で単色を指定する。曲線、線端、角丸は近似する。[ライセンス](examples/LUCIDE-LICENSE.txt)を同梱。
- [SVG Logos](https://github.com/gilbarbara/logos) は色を保って PNG として埋め込む。位置や大きさを変更できる。内部のパスの編集はできない。空の画像になるロゴは拒否する。ロゴは各製品の商標に注意して使う。
- どちらも名前の参照は原稿に残り、出力は自己完結する。変換時に警告するので `--strict` は保存前に止まる。名前で差し替える場合は原稿を残しておく。

TypeScript では `searchIcons("database")` と `{ type: "icon", id: "db", name: "lucide:database", x: 20, y: 20, size: 64 }` を使える。

### .excalidrawlib の素材を参照する

ローカルの v2 ファイルを 1 つ、`--library` で指定する。`symbols.excalidrawlib` は手持ちのファイル名に置き換える。素材名を省略すると一覧を取得できる。

```sh
excalictl icons --library symbols.excalidrawlib
excalictl icons database --library symbols.excalidrawlib
```

`libraryItems[].ref` を通常 SVG または compact 原稿の `data-icon` に貼る。次は ID が `database`、表示名が `lucide:database` の素材を 2 回使う例。手持ちの素材に合わせて書き換え、`replication.source.svg` として保存する。ID の完全一致を優先し、同名の候補が複数あれば ID 指定を求めて停止する。

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <use id="writer" data-icon="lib:database" x="0" y="0" data-size="72"/>
  <use id="reader" data-icon="lib:lucide:database" x="160" y="0" data-size="72"/>
</svg>
```

```sh
excalictl convert replication.source.svg db.svg --library symbols.excalidrawlib --visual --strict &&
  excalictl lint db.svg --strict --visual
```

[リポジトリで試す](#リポジトリで試す)場合は `just icons` で[作例](examples/icons.ts)を実行すると、`test-results/icons/` にこの例で使える `lucide.excalidrawlib` と `replication.source.svg` が生成される。

素材内の図形、文字、矢印の接続、グループを配置ごとに複製する。たとえば `writer` 内の `box` の ID は `writer.box` になる。出力した SVG と .excalidraw はライブラリなしで再編集できる。素材の更新を反映するには、元の参照付き原稿から再変換する。出力を編集してもライブラリには書き戻さない。

ライブラリは 2 MiB まで。SVG からファイルや URL を開くことはない。配置する素材は変換時に検証し、画像、外部リンク、壊れた接続など対応範囲外の要素があれば停止する。作図途中の点など保存できない情報があれば警告する。`--strict` では警告があると出力しない。

TypeScript では `searchLibrary(library, "database")` で候補を調べ、`editor.convert(source, { library })` に同じファイルの **JSON 文字列** を渡す。`shapesToSvg` の `icon` には検索結果の `ref` を `name` として指定できる。

### スライドに埋め込む

[スライド用の作図例](examples/slides.ts) は、架空の注文画面の改善を 12 枚で説明する。AI には図と一緒に、全幅か本文の横かを指定する。横長の分岐図を本文横に縮めると、最小文字は約 12.5 px になる。同じ要素を縦に並べた例では約 24.5 px になる。

| 1280×720 のスライドでの配置 | 図の例                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| 見出しの下に全幅で 1 図     | 処理時間の内訳、変更前後の比較、シーケンス図、分岐図、ガントチャート、折れ線グラフ、判定表 |
| 本文の横に 1 図             | 横棒グラフ、優先度マトリクス、レイヤー図、100 個の点で示す割合、循環図、縦型の分岐図       |

以下の作例は[リポジトリのセットアップ](#リポジトリで試す)後に実行する。

```sh
just slides
just cli lint test-results/slides/figures/decision-split.svg --visual --strict
```

[生成スクリプト](examples/build-slides.ts) は `test-results/slides/` を更新する。CI では `slide-examples` から取得できる。手で編集する場合はファイルを別の場所にコピーしておく。

- `index.html` だけで、図と文字サイズを一覧で比較し、使いたい図をダウンロードできる。
- `deck.md` は本編、`fit.md` は分岐図を同じ幅に置いた 2 枚の比較。Markdown に `![価格の確認手順](figures/decision-split.svg)` のように書く。
- `figures/` はシーン入り SVG、`scenes/` は Excalidraw JSON、`source/` は変換前の SVG、`png/` は画像として貼るための 2 倍解像度の PNG。編集用に SVG か JSON を残す。
- `report.json` に文字サイズの推定値、編集可能な要素数、フォントや矢尻などの変換警告、描画検査の結果を保存する。シーン入り SVG を再読込して確認する。シーケンス図の矢印とマトリクスの軸は固定位置の線で、箱には追従しない。

この例の文字サイズは、見出し 1 行、画像枠が全幅 1136×516 px または本文横 574×516 px のときの値。採用した配置で最小文字が 20 px 未満なら生成を中止する。これは作例の目安で、通常の `--visual` は貼り付け先の倍率を判定しない。

隣にローカル SVG 対応の [explainer](https://github.com/mizchi/explainer) があれば、次の手順で単体で開ける HTML スライドを作れる。スライドでは画像として表示し、書き出した `slide-NN.svg` を Excalidraw で編集できる。

```sh
builder=../explainer/skills/d2-slides/assets/build-deck.mjs
node "$builder" test-results/slides/deck.md --out test-results/slides/built
node "$builder" test-results/slides/fit.md --out test-results/slides/fit
```

## Node.js API

TypeScript からは図形の配列を扱う `shapesToSvg`、箱と矢印を定義する `defineDiagram`、変換と編集を行う `openEditor` を使える。以下の `examples/` と `just` を使う例は[リポジトリのセットアップ](#リポジトリで試す)後に実行する。

<details>
<summary>型付きの図形を SVG と Excalidraw の間で往復する</summary>

[図形の例](examples/shapes.ts) は曲線、グループ、ひし形、接続した矢印、ラベル付き矩形、筆圧のある線を組み合わせる。

```sh
just build
node examples/shapes.ts > drawing.svg
just cli convert drawing.svg drawing.excalidraw
just cli convert drawing.excalidraw editable.svg
just cli convert drawing.excalidraw plain.svg --plain
```

Excalidraw で続けて編集するなら `drawing.excalidraw` かシーン入りの `editable.svg` を開く。SVG エディタでパスの制御点を触りたいときは `plain.svg` を使う。`--plain` は編集履歴とキャンバス設定を省くため必ず警告が出る。`--strict` と一緒に指定すると保存を中止する。

```ts
import { openEditor, shapesToSvg, sceneToShapes, type Shape } from "excalictl";

const shapes = [
  { type: "path", id: "wave", d: "M 0 60 Q 50 0 100 60 T 200 60", stroke: "#087f5b" },
  { type: "ellipse", id: "dot", x: 220, y: 45, width: 30, height: 30, fill: "#a5d8ff" },
] as const satisfies readonly Shape[];

const editor = await openEditor();
try {
  const result = await editor.convert(shapesToSvg(shapes));
  const restored = sceneToShapes(JSON.parse(result.json));
  console.error(...result.warnings, ...restored.warnings);
  console.log(shapesToSvg(restored.shapes));
} finally {
  await editor.close();
}
```

- `Shape` は矩形、楕円、ひし形、多角形、折れ線、矢印、パス、手描き線、単一行テキスト、PNG、グループの判別共用体。座標は矩形などの左上と各頂点の絶対位置を指定する。パスの `x` と `y` は `d` に加える平行移動量。色は `#rgb`、`#rrggbb`、`transparent` を使う。
- `shapesToSvg` ではグループを31階層まで入れ子にできる。ラベル付き矩形は箱と文字で2要素として数え、全体で500要素、PNG は32枚、出力は UTF-8 で 2 MiB まで。上限を超えると書き出し時にエラーになる。
- 通常 SVG の単一パスは `M L H V Q T C S A Z` とその小文字に対応する。楕円弧のフラグは区切って書く。Excalidraw 上の曲線は折れ線で編集する。矢印を除く曲線の検査済み `d` を `customData.excalictl.d` に保存し、頂点列が一致すれば移動量を加えて復元する。頂点が変わったら警告し、最新の折れ線を出力する。外部ツールがこの属性を削除した場合は曲線に戻せない。
- 軸に沿ったひし形は `diamond`、それ以外の多角形は閉じた線になる。グループは `data-group`、手描き線は `data-freedraw` と `data-pressures` が残っていれば再編集できる。通常 SVG の手描き線は一定幅で表示する。
- 塗りと矢印のない複合パスは `M`・`m` ごとに分割し、元の ID でグループ化する。各線には `元のID.1` から連番を付ける。通常 SVG に戻してもグループとして残る。寸法付きの無名アイコンを `--profile import` で読むと、寸法や余白を優先し PNG 化する場合がある。
- ラベルのない矩形、楕円、ひし形の単独の `rotate(角度 [中心X 中心Y])` を扱える。`Shape.rotation` は図形の中心を軸にした度数。線や図形の `opacity` は SVG では 0〜1、`Shape` では 0〜100。`strokeStyle` は `solid`・`dashed`・`dotted`。2 値の `stroke-dasharray` は破線または点線に近似し、間隔の変化を警告する。
- 単一行の文字は `textAlign` に `left`・`center`・`right` を指定できる。`x` は揃える位置の座標で、中央揃えなら文字列の中心になる。
- 通常 SVG への書き出しでは両端の接続と標準の矩形ラベル（`箱のID.label`）を復元する。グループ内のラベルは箱と同じ階層で箱の直後に置く。既存の階層や重なり順が変わる場合は警告する。ラベルが別のグループに属している場合は、そのグループを保ち、箱との接続を外すことを警告する。
- 片端だけの接続、手描きの揺れ、角丸や模様などが失われる場合も警告する。複数行の文字、塗りのある複合パス、グループの回転はこの経路では未対応。線は近似後に各256点、手描き線を含む全体で5000点まで。

</details>

<details>
<summary>TypeScript で原稿を書いて Excalidraw で編集する</summary>

`defineDiagram` は箱の ID と有向辺を定義から推論する。たとえば下の定義では `move` の対象は `"api"` と `"db"`、`insert` で分割できる辺は `"api->db"` だけになる。

無効な ID や方向は型検査で分かる。JSON などから動的に渡したデータは実行時にも検査し、未対応の属性、存在しない接続先、重複した辺などを拒否する。

```ts
import { defineDiagram, openEditor } from "excalictl";

const diagram = defineDiagram({
  nodes: {
    api: { label: "注文 API", x: 140, y: 60, fill: "#a5d8ff" },
    db: { label: "DB", x: 670, y: 60 },
  },
  edges: [["api", "db"]],
});

const editor = await openEditor();
try {
  const { json, svg, warnings } = await diagram.convert(editor);
  console.log(warnings);
  const edited = await editor.patch(json, [diagram.move("db", 50, 0), diagram.text("db", "SQL")]);
  const back = await diagram.sync(editor, edited.svg);
  console.log(back.spec.nodes.db, back.warnings);
  const next = defineDiagram(back.spec);
  console.log(next.insert("api->db", "cache", "Redis"));
} finally {
  await editor.close();
}
```

- 各箱は 168 × 56 で、`x` と `y` は中心座標。任意の `fill` には 3 桁または 6 桁の 16 進色か `transparent` を使う。
- **Excalidraw で開くのは `convert` が返す `json`（.excalidraw）か `svg`（シーン入り SVG）**。`diagram.compactSvg` は `--profile compact` 用の原稿。
- `move`、`text`、`insert`、`add`、`place` はそれぞれ 1 件の `Operation` を作る。補完候補は定義時点の ID で、操作を作っても原稿は変わらない。
- `sync` は元の図と編集後のシーンを照合し、矩形の移動と改名を反映した新しい `spec`、適用した `ops`、警告を返す。元の TypeScript ファイルは書き換えない。矢印の経路を再計算するときは警告し、色変更や箱の追加・削除など同期できない編集があれば中止する。その場合は編集後のシーンを保持する。

[サンプル](examples/diagram.ts) は `just build` 後に次のように使う。最初のファイルを Excalidraw で開き、移動と改名を試して `edited.excalidraw` として保存する。2 行目で更新した定義を JSON に取り出せる。警告は標準エラーに出る。

```sh
node examples/diagram.ts > diagram.excalidraw
node examples/diagram.ts edited.excalidraw > updated.json
```

</details>

<details>
<summary>既存の SVG に操作を適用する</summary>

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

</details>

## 開発と検証

### リポジトリで試す

Node.js 24.11 以上、pnpm 12、just を使う。初回の `just setup` で依存と Playwright の Chromium を用意し、配布用のファイルをビルドする。以降はリポジトリのルートで実行する。

```sh
just setup
just cli patch examples/service.svg examples/change.json patched.svg --strict
just cli convert patched.svg service.excalidraw
just cli lint service.excalidraw --strict
```

[注文処理の図](examples/service.svg) に [3 操作](examples/change.json) を適用する。API を右へ 40px 動かすと、API の 72px 下にある監査ログも動く。DB の位置を固定したままラベルを PostgreSQL に変更し、途中に Redis を挿入する。保存先が既に存在する場合は中止する。

```json
[
  ["move", "api", 40, 0],
  ["text", "db", "PostgreSQL"],
  ["insert", "api->db", "cache", "Redis"]
]
```

[作図パターン早見表](examples/patterns.ts) は 8 例を 1 枚にまとめ、用途と編集のヒントを添える。`patterns.excalidraw` を開くと、見出しや説明を含めずに図ごとに選んでコピーできる。

```sh
node examples/patterns.ts > patterns.svg
just cli convert patterns.svg patterns.excalidraw
```

### 検査とテスト

```sh
just check
just typecheck
just test
just visual
just mutate
```

- `just check` は [Vite+ の `vp check`](https://viteplus.dev/guide/check) で書式、lint、型を検査する。型検査だけなら `just typecheck`（`pnpm run typecheck`）を使う。どちらも Vite+ 同梱の tsrs で、実装と [公開 API の型テスト](test/api.mts) を検査する。
- `just test` は `vp test run` で単体テストと Chromium・CLI の結合テストを実行する。
- `just visual` はビルド後に `examples/` の SVG を全件変換し、描画に指摘があれば失敗する。変換前後の比較ページを `test-results/visual/index.html` に作り、vlmkit の `check integrity` と `check a11y contrast` でページも検査する。幅 1280px と 375px の PNG は同じディレクトリに保存する。CI では `visual-examples` から取得できる。
- `just build` は `vp pack` で実装と型宣言を `dist/` に生成する。配布用のアーカイブは `pnpm pack` で作る。チェックアウトから開発中の CLI を試すときは `just cli` を使う。
- `just mutate` は [mizchi/mutator](https://github.com/mizchi/mutator) と Vite+ を使い、[対象の設定](mutator.config.ts) にある CLI の引数検査、ライブラリの読み込み、型付き原稿、パス解析、図形変換、ラベルと矢印の接続、配置、シーン検査、差分とマージ、Mermaid / D2 への書き出しを検査する。変異の型検査にも tsrs を使う。各変異は [単体テスト](vitest.mutation.ts) に直接読み込ませる。別プロセスでの CLI 実行や Chromium 内でのみ動く SDK・SVG 処理はこのスコアに含まない。

```sh
just mutate --include src/layout.ts
just mutate --since main
```

最初のコマンドは配置だけを対象にする。次のコマンドは `main` との差分に絞る。結果は `.mutator/report/index.html` と `.mutator/report/mutation.json` に保存される。`Survived` は変異を検出できなかった箇所、`NoCoverage` はテストで実行されなかった箇所を示す。型検査で不成立になった `CompileError` はスコアの分母に含まれない。

### GitHub Actions

[CI](.github/workflows/ci.yml) は PR、`main` への push、手動実行で動く。Vite+ の検査・Chromium を使うテスト・ビルド後の CLI による簡略原稿の検査と並行して、Mutator を実行する。

[GUI テスト](test/diagram.integration.test.ts) は Chromium で Excalidraw を開き、ラベルの改名と箱のドラッグを行う。グループを組み直した後の接続と重なり順、曲線の移動後のパスと筆圧も確認する。JSON とシーン入り SVG の読み込み・保存の全 4 通りで、接続、文字、位置、原稿への同期と再変換を確認する。

PR ではベースコミットとの差分と、変更したテストが対象にするコードを調べる。`main` への push と手動実行では設定済みのモジュールをすべて調べる。未検出の変異は警告として扱う。実行結果の `mutation-report` から HTML と JSON を 14 日間ダウンロードできる。

### npm への公開

`package.json` の version と一致する `v<version>` タグを push すると、[release.yml](.github/workflows/release.yml) が型検査とテストを実行し、ビルドしたパッケージを npm に公開する。通常版は `latest`、プレリリース版は `next` を更新する。npm の Trusted Publisher には `mizchi/excalictl` の `release.yml` を登録し、公開ジョブだけが OIDC を使う。
