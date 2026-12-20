# 作図例とスライド

[English](examples.md) · **日本語** · [README](../README.ja.md) · [CLI](cli.ja.md) · [Node.js API](api.ja.md) · [開発に参加する](../CONTRIBUTING.ja.md)

[インストール](../README.ja.md#インストール)後に試せる例と、リポジトリから生成する作例を紹介する。出力を保存する前に [CLI の警告と保持範囲](cli.ja.md#入力と保持範囲)を確認する。

[作図例](#図のパターン) · [アイコン](#アイコンを名前で配置する) · [ライブラリ](#excalidrawlib-の素材を参照する) · [スライド](#スライドに埋め込む)

## 図のパターン

npm パッケージには次の 8 例が入っている。たとえば分岐図は 13 要素すべてを編集できるが、フォントや矢尻の形は変わる。`lint` の `warnings` を確認し、変更を受け入れられる場合に `convert` を実行する。

```sh
excalictl lint node_modules/excalictl/examples/patterns/decision.svg
excalictl convert node_modules/excalictl/examples/patterns/decision.svg decision.excalidraw
```

| [分岐図](../examples/patterns/decision.svg)                     | [シーケンス図](../examples/patterns/sequence.svg)                |
| --------------------------------------------------------------- | ---------------------------------------------------------------- |
| ![ひし形から2つの処理に分岐](../examples/patterns/decision.svg) | ![3者のリクエストと応答](../examples/patterns/sequence.svg)      |
| [集合図](../examples/patterns/sets.svg)                         | [軌道図](../examples/patterns/orbits.svg)                        |
| ![半透明の円を重ねた集合図](../examples/patterns/sets.svg)      | ![中心を共有する回転楕円](../examples/patterns/orbits.svg)       |
| [時系列グラフ](../examples/patterns/series.svg)                 | [ドーナツグラフ](../examples/patterns/allocation.svg)            |
| ![曲線と基準線を持つ時系列](../examples/patterns/series.svg)    | ![円弧を組み合わせた構成比](../examples/patterns/allocation.svg) |
| [チップと配線](../examples/patterns/circuit.svg)                | [重ねたカード](../examples/patterns/cards.svg)                   |
| ![個別に編集できる配線](../examples/patterns/circuit.svg)       | ![回転した矩形と署名](../examples/patterns/cards.svg)            |

分岐図の矢印は接続先を動かすと追従する。シーケンス図の矢印は時系列の位置を保つ独立した線。グラフは図形として編集できる。数値を変えたときの自動再計算は行わない。

### 一覧から図をコピーする

[リポジトリのセットアップ](../CONTRIBUTING.ja.md#リポジトリで試す)後、[作図パターン早見表](../examples/patterns.ts)を生成すると、8 例と編集のヒントを 1 枚にまとめられる。`patterns.excalidraw` を開くと、見出しや説明を含めずに図ごとに選んでコピーできる。

```sh
node examples/patterns.ts > patterns.svg &&
  just cli convert patterns.svg patterns.excalidraw
```

## アイコンを名前で配置する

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
- [Lucide](https://github.com/lucide-icons/lucide) は線や楕円などのグループとして編集できる。`stroke` で単色を指定する。曲線、線端、角丸は近似する。[ライセンス](../examples/LUCIDE-LICENSE.txt)を同梱。
- [SVG Logos](https://github.com/gilbarbara/logos) は色を保って PNG として埋め込む。位置や大きさを変更できる。内部のパスの編集はできない。空の画像になるロゴは拒否する。ロゴは各製品の商標に注意して使う。
- どちらも名前の参照は原稿に残り、出力は自己完結する。変換時に警告するので `--strict` は保存前に止まる。名前で差し替える場合は原稿を残しておく。

TypeScript では `searchIcons("database")` と `{ type: "icon", id: "db", name: "lucide:database", x: 20, y: 20, size: 64 }` を使える。

## .excalidrawlib の素材を参照する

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

手元にライブラリがなければ、[リポジトリのセットアップ](../CONTRIBUTING.ja.md#リポジトリで試す)後に [`just icons`](../examples/icons.ts) を実行する。上の `symbols.excalidrawlib` を `test-results/icons/lucide.excalidrawlib` に置き換えて試せる。同時に生成されるレプリケーションの図は、ラベルや矢尻の変換で警告が出る。利用前に `test-results/icons/replication.json` を確認する。

素材内の図形、文字、矢印の接続、グループを配置ごとに複製する。たとえば `writer` 内の `box` の ID は `writer.box` になる。出力した SVG と .excalidraw はライブラリなしで再編集できる。素材の更新を反映するには、元の参照付き原稿から再変換する。出力を編集してもライブラリには書き戻さない。

ライブラリは 2 MiB まで。SVG からファイルや URL を開くことはない。配置する素材は変換時に検証し、画像、外部リンク、壊れた接続など対応範囲外の要素があれば停止する。作図途中の点など保存できない情報があれば警告する。`--strict` では警告があると出力しない。

TypeScript では `searchLibrary(library, "database")` で候補を調べ、`editor.convert(source, { library })` に同じファイルの **JSON 文字列** を渡す。`shapesToSvg` の `icon` には検索結果の `ref` を `name` として指定できる。

## スライドに埋め込む

[スライド用の作図例](../examples/slides.ts) は、架空の注文画面の改善を 12 枚で説明する。AI には図と一緒に、全幅か本文の横かを指定する。横長の分岐図を本文横に縮めると、最小文字は約 12.5 px になる。同じ要素を縦に並べた例では約 24.5 px になる。

| 1280×720 のスライドでの配置 | 図の例                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| 見出しの下に全幅で 1 図     | 処理時間の内訳、変更前後の比較、シーケンス図、分岐図、ガントチャート、折れ線グラフ、判定表 |
| 本文の横に 1 図             | 横棒グラフ、優先度マトリクス、レイヤー図、100 個の点で示す割合、循環図、縦型の分岐図       |

以下の作例は[リポジトリのセットアップ](../CONTRIBUTING.ja.md#リポジトリで試す)後に実行する。

```sh
just slides
just cli lint test-results/slides/figures/decision-split.svg --visual --strict
```

[生成スクリプト](../examples/build-slides.ts) は `test-results/slides/` を更新する。CI では `slide-examples` から取得できる。手で編集する場合はファイルを別の場所にコピーしておく。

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
