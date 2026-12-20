# <img src="docs/images/excalictl.png" width="36" height="36" align="center" alt=""> excalictl

[English](README.md) · **日本語**

**excalictl は、Excalidraw のシーンデータを、人間と AI が同じ図を相互に編集するための中間フォーマットとして扱う CLI です。**

AI が SVG 原稿から図を作り、シーンを `.excalidraw` ファイルまたはシーン入り SVG として保存します。人間が Excalidraw で箱を動かしたりラベルを書き換えたりしたら、AI は `diff` で変更を確認し、`sync` で原稿に反映して編集を続けられます。

[インストール](#インストール) · [クイックスタート](#クイックスタート) · [スキル](#エージェント用スキル) · [CLI ガイド](docs/cli.ja.md) · [作図例](docs/examples.ja.md) · [Node.js API](docs/api.ja.md) · [開発に参加する](CONTRIBUTING.ja.md)

たとえば API と DB の接続を描くには、ラベル 2 つと矢印 1 本を指定する。`--profile compact` で読み込むと、ラベルごとに箱ができる。`excalictl` をインストールした環境で次の例を試せる。

```sh
excalictl lint - --profile compact --strict <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg">
  <text id="api" x="120" y="60">API</text>
  <text id="db" x="480" y="60">DB</text>
  <path data-edge="api->db"/>
</svg>
SVG
```

`lint` はファイルを作らず、結果を JSON で返す。この例では編集可能な要素 `quality.editable` が `5`（箱 2、ラベル 2、矢印 1）、保持した接続 `quality.connections.retained` が `1`、警告 `warnings` が `[]` になる。

## インストール

Node.js 24.11 以上と pnpm を使う。`package.json` のあるディレクトリで、[npm パッケージ](https://www.npmjs.com/package/excalictl) と、図の検査・変換に使う Chromium をインストールする。

```sh
pnpm add -D --ignore-scripts excalictl@latest
pw=$(node -p 'require("./node_modules/excalictl/package.json").dependencies.playwright')
pnpm dlx "playwright@$pw" install chromium
export PATH="$PWD/node_modules/.bin:$PATH"
excalictl --help
```

以降の例は同じシェルで実行する。`excalictl` の更新時は、依存する Playwright のバージョンに合わせて Chromium も上の手順でインストールする。CLI はローカルで動作し、AI の API キーは不要。

## クイックスタート

[コードレビューの流れ](examples/loop.svg)を例に、同梱の[簡略原稿](examples/loop.compact.svg)をスライド用の SVG に変換し、ローカルエディタで開く。

```sh
excalictl convert node_modules/excalictl/examples/loop.compact.svg loop.svg --profile compact --visual --strict &&
  excalictl open loop.svg --local
```

![ローカルエディタで loop.svg を開いた画面。コードレビューの流れと、編集・保存ボタンが見える](docs/images/local-preview.png)

1. `convert` が返す JSON を確認する。この例では `quality.editable` が `21`、`warnings` が `[]` になる。`--visual` は文字の重なりや見切れを検査する。`--strict` を付けると、情報の欠落や描画の問題で警告が出たときに保存を中止する。
2. ブラウザで「編集」を押し、箱を動かすか、ラベルをダブルクリックして書き換える。「プレビュー」で図全体を確認する。
3. 「.excalidraw 保存」で `loop.edited.excalidraw` をダウンロードする。**自動保存はない**ので、保存を確認してからターミナルで Ctrl+C を押す。

ダウンロードしたファイルを作業ディレクトリに置き、編集後の SVG を作る。ブラウザの「SVG 保存」で `loop.edited.svg` を保存した場合は、この変換を省ける。

```sh
excalictl convert loop.edited.excalidraw loop.edited.svg --visual --strict
```

Markdown には `![レビューの流れ](loop.edited.svg)` と書いて埋め込める。SVG にはシーンが入っているので、後から Excalidraw で開いて編集できる。CLI は既存のファイルを上書きしない。繰り返し試すときは出力名を変える。

**原稿と編集後のシーンを両方残しておく。** `sync` でラベルの変更と矩形の移動を原稿に戻せる。図形の削除など、原稿で再現できない編集があると停止する。他のツールから SVG を取り込む際は、フォントの変更、パスの近似、一部の要素の PNG 化が起こり得る。変換前に[入力と保持範囲](docs/cli.ja.md#入力と保持範囲)を確認する。

## エージェント用スキル

`excalictl@0.1.2` から [excalictl スキル](skills/excalictl/SKILL.md) を同梱している。入力形式の選び方、変換時の警告の読み方、人の編集を原稿に戻す手順を AI に伝える。CLI を直接使う場合は設定不要。

pnpm が `excalictl` の `skills` を承認待ちと表示した場合は、`pnpm approve` で内容を確認し、使いたいスキルだけを選ぶ。Codex 用のリンクが `.agents/skills/excalictl` に作られる。

プロジェクトにスキルをコピーする場合は [skills CLI](https://github.com/vercel-labs/skills) を使う。Claude Code では `codex` を `claude-code` に替える。

```sh
pnpm dlx skills@1.11.0 add ./node_modules/excalictl/skills/excalictl --project --agent codex --copy --no-lockfile
```

コピーを更新するにはパッケージの更新後に同じコマンドを実行する。導入後、Codex の新しいセッションで次のように依頼できる。

> $excalictl を使って、注文 API から DB への流れを描いてください。編集できる SVG と原稿を残し、ラベルの重なりと矢印の接続を確認してください。

[AI への指示例](docs/cli.ja.md#ai-への指示例)では、箱の間に Redis を追加し、ブラウザでラベルを変更して `diff` と `sync` で原稿に反映する手順を紹介する。

## Node.js API

同じ操作を TypeScript からも実行できる。次の例は `excalictl` をインストールしたプロジェクトで ES モジュールとして実行する。

```ts
import { defineDiagram, openEditor } from "excalictl";

const diagram = defineDiagram({
  nodes: {
    api: { label: "API", x: 120, y: 60 },
    db: { label: "DB", x: 480, y: 60 },
  },
  edges: [["api", "db"]],
});

const editor = await openEditor();
try {
  const { quality, warnings } = await diagram.convert(editor);
  console.log(quality.editable, warnings); // 5 []
} finally {
  await editor.close();
}
```

## ガイド

| やりたいこと                                         | 参照先                                                                                                                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 図を検査・変換・編集・マージする                     | [コマンド一覧](docs/cli.ja.md#コマンド一覧)と [JSON 出力](docs/cli.ja.md#ai-エージェントや-explainer-から呼ぶ)                                                                                                |
| 文字の崩れを検査し、ローカルで図を編集する           | [描画の検査](docs/cli.ja.md#描画の崩れを検査する)と[ローカル編集](docs/cli.ja.md#ローカルでプレビュー編集する)                                                                                                |
| アイコンや `.excalidrawlib` 素材でスライドの図を作る | [作図例](docs/examples.ja.md)、[アイコン](docs/examples.ja.md#アイコンを名前で配置する)、[ライブラリ](docs/examples.ja.md#excalidrawlib-の素材を参照する)、[スライド](docs/examples.ja.md#スライドに埋め込む) |
| 型付きの図形や図の定義を使う                         | [Node.js API](docs/api.ja.md)                                                                                                                                                                                 |
| 不具合を報告する、修正を検証する、リリースする       | [開発に参加する](CONTRIBUTING.ja.md)                                                                                                                                                                          |

## ライセンス

[MIT](LICENSE)。[Lucide のライセンス](examples/LUCIDE-LICENSE.txt)を同梱している。製品ロゴを使う際は各製品の商標に注意する。

## 参考プロジェクト

- [Excalidraw](https://github.com/excalidraw/excalidraw) のシーン形式、エディタ、SVG 描画機能を使っている。
- [vlmkit](https://github.com/mizchi/vlmkit) で描画した図の文字位置とコントラストを検査する。
- [Lucide](https://github.com/lucide-icons/lucide) の線画アイコンを編集可能な図形に変換し、[SVG Logos](https://github.com/gilbarbara/logos) の製品ロゴをカラーで埋め込む。
