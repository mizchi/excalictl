---
name: excalictl
description: excalictl で SVG と Excalidraw の図を作成・検査・相互変換する。スライドに埋め込む編集可能な図の作成、既存の図への変更、.excalidrawlib の素材配置、ブラウザでの編集を原稿に戻す作業に使う。
---

# excalictl

プロジェクトの `pnpm exec excalictl --help` で利用可能なコマンドを確認する。以下の例は `export PATH="$PWD/node_modules/.bin:$PATH"` を実行したシェルで使う。Node.js 24.11 以上とパッケージに対応する Playwright の Chromium が必要。導入手順は `node_modules/excalictl/README.ja.md`、コマンドの詳細は `node_modules/excalictl/docs/cli.ja.md` にある。

## 入力に応じて原稿を選ぶ

- 箱と矢印を新しく描くときは下の簡略 SVG に `--profile compact` を付ける。`text` の座標は箱の中心。ID がない文字は注記になる。矢印の両端には箱の ID を使う。
- 通常の SVG、シーン入り SVG、`.excalidraw` はプロファイル指定なしで読む。Mermaid、D2、Vega が出力した SVG は `--profile import` で検査する。出力したシーンを読み戻すときは入力用のプロファイルを外す。
- 既存の図は `lint` の `elements` から ID を取得し、変更する箇所だけを指定する。原稿、変換結果、人が編集したファイルは別名で残す。CLI は既存のファイルを上書きしない。

`order.compact.svg` の例

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <text id="api" x="120" y="60">注文 API</text>
  <text id="db" x="680" y="60">DB</text>
  <path data-edge="api->db"/>
</svg>
```

## 変更して検証する

新規作成は `lint` で原稿を検査してから `convert` に渡す。以下は注文 API と DB の間に Redis を追加する例。`insert` が元の矢印を 2 本に分割する。移動は `["move", "db", 40, 0]`、改名は `["text", "db", "PostgreSQL"]` を操作列に入れる。

```sh
excalictl lint order.compact.svg --profile compact --visual --strict &&
  printf '%s\n' '[["insert","api->db","cache","Redis"]]' |
    excalictl patch order.compact.svg - cached.compact.svg --profile compact --strict &&
  excalictl convert cached.compact.svg review.svg --profile compact --visual --strict &&
  excalictl lint review.svg --visual --strict
```

- 各コマンドの終了コードと標準出力の JSON の `ok` を確認し、失敗したら後続の処理を止める。`warnings`、`error.code`、`visual.findings` から対象と理由を伝える。`--strict` は警告があれば出力を作らない。
- `quality.text` と `quality.connections` の `retained` と `total` を比較する。上の例では文字 3 件、接続 2 本。`quality.editable`、`quality.images` と `fidelity` も読み、近似や PNG 化の影響を説明する。変換後に警告が消えても変換時の欠落は戻らない。許容された変更に限って `--strict` を外す。
- スライドにはシーン入りの `review.svg` を貼る。`.excalidraw` が必要なら `convert` の出力拡張子を変える。`--plain` は編集用シーンを省く。`--visual` では貼り付け後の文字サイズや矢印の向きは判定できないので、実際の表示サイズでも確認する。

## 素材を使う

`excalictl icons database` で名前を検索し、SVG 原稿に `<use id="store" data-icon="lucide:database" x="20" y="20" data-size="64"/>` を置く。Lucide の曲線は近似され、`logos:` のロゴは PNG になる。手持ちの素材は `excalictl icons --library symbols.excalidrawlib` の `libraryItems[].ref` を `data-icon` に使い、検査と変換にも同じ `--library` を付ける。

## 人の編集を反映する

`excalictl open review.svg --local` でプレビューと編集を切り替えられる。ブラウザを自動起動しない場合は `--no-open` を追加し、`localUrl` を使う間はプロセスを維持する。`open` で `--local` を省くと公式サイトの URL に図を含めるため、機密図には `--local` を使う。

「.excalidraw 保存」でダウンロードしたファイルを指定する。`diff` は編集前後のシーンを比較し、`sync` は変換元の原稿に矩形の移動と文字の変更を反映する。

```sh
excalictl diff review.svg review.edited.excalidraw &&
  excalictl sync cached.compact.svg review.edited.excalidraw updated.compact.svg --profile compact --strict &&
  excalictl lint updated.compact.svg --profile compact --visual --strict
```

色変更や図形の削除など原稿に戻せない編集があれば、編集済みシーンを保持して反映できなかった変更を報告する。
