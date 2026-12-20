# Node.js API

[English](api.md) · **日本語** · [README](../README.ja.md) · [CLI](cli.ja.md) · [作図例](examples.ja.md) · [開発に参加する](../CONTRIBUTING.ja.md)

TypeScript からは図形の配列を扱う `shapesToSvg`、箱と矢印を定義する `defineDiagram`、変換と編集を行う `openEditor` を使える。以下の `examples/` と `just` を使う例は[リポジトリのセットアップ](../CONTRIBUTING.ja.md#リポジトリで試す)後に実行する。

## 型付きの図形を SVG と Excalidraw の間で往復する

[図形の例](../examples/shapes.ts) は曲線、グループ、ひし形、接続した矢印、ラベル付き矩形、筆圧のある線を組み合わせる。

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

- `Shape` は矩形、楕円、ひし形、多角形、折れ線、矢印、パス、手描き線、単一行テキスト、PNG、[名前付きアイコン](examples.ja.md#アイコンを名前で配置する)、グループの判別共用体。座標は矩形などの左上と各頂点の絶対位置を指定する。パスの `x` と `y` は `d` に加える平行移動量。色は `#rgb`、`#rrggbb`、`transparent` を使う。
- `shapesToSvg` ではグループを31階層まで入れ子にできる。ラベル付き矩形は箱と文字で2要素として数え、全体で500要素、PNG は32枚、出力は UTF-8 で 2 MiB まで。上限を超えると書き出し時にエラーになる。
- 通常 SVG の単一パスは `M L H V Q T C S A Z` とその小文字に対応する。楕円弧のフラグは区切って書く。Excalidraw 上の曲線は折れ線で編集する。矢印を除く曲線の検査済み `d` を `customData.excalictl.d` に保存し、頂点列が一致すれば移動量を加えて復元する。頂点が変わったら警告し、最新の折れ線を出力する。外部ツールがこの属性を削除した場合は曲線に戻せない。
- 軸に沿ったひし形は `diamond`、それ以外の多角形は閉じた線になる。グループは `data-group`、手描き線は `data-freedraw` と `data-pressures` が残っていれば再編集できる。通常 SVG の手描き線は一定幅で表示する。
- 塗りと矢印のない複合パスは `M`・`m` ごとに分割し、元の ID でグループ化する。各線には `元のID.1` から連番を付ける。通常 SVG に戻してもグループとして残る。寸法付きの無名アイコンを `--profile import` で読むと、寸法や余白を優先し PNG 化する場合がある。
- ラベルのない矩形、楕円、ひし形の単独の `rotate(角度 [中心X 中心Y])` を扱える。`Shape.rotation` は図形の中心を軸にした度数。線や図形の `opacity` は SVG では 0〜1、`Shape` では 0〜100。`strokeStyle` は `solid`・`dashed`・`dotted`。2 値の `stroke-dasharray` は破線または点線に近似し、間隔の変化を警告する。
- 単一行の文字は `textAlign` に `left`・`center`・`right` を指定できる。`x` は揃える位置の座標で、中央揃えなら文字列の中心になる。
- 通常 SVG への書き出しでは両端の接続と標準の矩形ラベル（`箱のID.label`）を復元する。グループ内のラベルは箱と同じ階層で箱の直後に置く。既存の階層や重なり順が変わる場合は警告する。ラベルが別のグループに属している場合は、そのグループを保ち、箱との接続を外すことを警告する。
- 片端だけの接続、手描きの揺れ、角丸や模様などが失われる場合も警告する。複数行の文字、塗りのある複合パス、グループの回転はこの経路では未対応。線は近似後に各256点、手描き線を含む全体で5000点まで。

## TypeScript で原稿を書いて Excalidraw で編集する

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

[サンプル](../examples/diagram.ts) は `just build` 後に次のように使う。最初のファイルを Excalidraw で開き、移動と改名を試して `edited.excalidraw` として保存する。2 行目で更新した定義を JSON に取り出せる。警告は標準エラーに出る。

```sh
node examples/diagram.ts > diagram.excalidraw
node examples/diagram.ts edited.excalidraw > updated.json
```

## 既存の SVG に操作を適用する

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

同じ editor を複数の図で再利用できる。ライブラリは結果と警告を返す。書き込み可否は呼び出し元が決める。[公開 API の型](https://github.com/mizchi/excalictl/blob/main/src/types.ts) は実装と共有している。`patch` は入力の種類に応じて `SourceResult` か `Result` を返す。元の SVG の座標を読むときは `"boxes" in result`、シーンの要素を読むときは `"elements" in result` で判別する。
