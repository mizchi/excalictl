# Node.js API

**English** · [日本語](api.ja.md) · [README](../README.md) · [CLI](cli.md) · [Examples](examples.md) · [Contributing](../CONTRIBUTING.md)

Use `shapesToSvg` to turn a shape array into SVG, `defineDiagram` for boxes and arrows, and `openEditor` for conversion and editing. To run commands that use `examples/` or `just`, first [set up a local checkout](../CONTRIBUTING.md#local-setup).

## Round-trip typed shapes through SVG and Excalidraw

The [shapes example](../examples/shapes.ts) combines curves, groups, a diamond, connected arrows, labeled rectangles, and a freehand stroke with pressure data.

```sh
just build
node examples/shapes.ts > drawing.svg
just cli convert drawing.svg drawing.excalidraw
just cli convert drawing.excalidraw editable.svg
just cli convert drawing.excalidraw plain.svg --plain
```

Open `drawing.excalidraw` or `editable.svg` to continue editing the embedded scene in Excalidraw. Use `plain.svg` to work with path control points in an SVG editor. `--plain` always warns because it drops edit history and canvas settings. Combining it with `--strict` prevents saving.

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

- `Shape` is a discriminated union of rectangles, ellipses, diamonds, polygons, polylines, arrows, paths, freehand strokes, single-line text, PNGs, [named icons](examples.md#named-icons), and groups. Use absolute positions for the top left of a box and for vertices. A path's `x` and `y` translate the coordinates in `d`. Colors accept `#rgb`, `#rrggbb`, or `transparent`.
- `shapesToSvg` allows up to 31 levels of nested groups. A labeled rectangle counts as two elements. Export fails above 500 elements, 32 PNGs, or 2 MiB of UTF-8 output.
- Regular SVG paths support `M L H V Q T C S A Z` and their lowercase variants. Separate elliptical arc flags. Excalidraw represents curves as editable polylines. For curves other than arrows, the CLI stores the validated `d` in `customData.excalictl.d`. If the vertices still match, it restores the curve with any translation applied. Changed vertices trigger a warning and export as the current polyline. If an external tool removes this property, the original curve cannot be restored.
- Axis-aligned diamonds become `diamond` elements. Other polygons become closed lines. Groups remain editable if `data-group` survives. Freehand strokes require `data-freedraw` and `data-pressures`. Regular SVG renders freehand strokes at a constant width.
- The CLI splits an unfilled compound path without arrowheads at each `M` or `m`. It groups the lines under the original ID and numbers them starting at `originalID.1`. Exporting to regular SVG keeps the group. With `--profile import`, an unnamed icon with explicit dimensions may become a PNG to preserve its size and margins.
- Unlabeled rectangles, ellipses, and diamonds support a single `rotate(angle [cx cy])`. `Shape.rotation` uses degrees around the shape's center. Opacity ranges from 0 to 1 in SVG and 0 to 100 in `Shape`. The `strokeStyle` options are `solid`, `dashed`, and `dotted`. A two-value `stroke-dasharray` becomes an approximate dashed or dotted line with a warning about spacing changes.
- For single-line text, set `textAlign` to `left`, `center`, or `right`. The `x` coordinate anchors the chosen alignment. For centered text it marks the midpoint.
- Plain SVG export restores connections at both ends and standard rectangle labels (`boxID.label`). A grouped label goes directly after its box at the same depth. Changes in nesting or stacking order trigger a warning. If a label belongs to a different group, the CLI preserves that group and warns that it detached the label from its box.
- The CLI also warns about lost connections at a single endpoint, hand-drawn roughness, rounded corners, or fill patterns. This route does not support multiline text, filled compound paths, or rotated groups. Approximated lines have a limit of 256 points each. The diagram can contain up to 5,000 points including freehand strokes.

## Define a diagram in TypeScript and edit it in Excalidraw

`defineDiagram` infers box IDs and directed edges from the definition. In this example, `move` accepts `"api"` and `"db"`. The only edge `insert` can split is `"api->db"`.

TypeScript catches invalid IDs and directions. Runtime checks for dynamic input such as JSON reject unsupported properties, missing endpoints, and duplicate edges.

```ts
import { defineDiagram, openEditor } from "excalictl";

const diagram = defineDiagram({
  nodes: {
    api: { label: "Order API", x: 140, y: 60, fill: "#a5d8ff" },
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

- Each box measures 168 × 56 with its center at `x` and `y`. The optional `fill` takes a three- or six-digit hex color or `transparent`.
- **Open the `json` or `svg` returned by `convert` in Excalidraw.** Save `json` as `.excalidraw`. The `svg` contains the scene. Use `diagram.compactSvg` as source for `--profile compact`.
- `move`, `text`, `insert`, `add`, and `place` each create one `Operation`. Autocomplete uses the IDs in the definition. Creating an operation leaves the source unchanged.
- `sync` compares the original diagram against the edited scene. It returns a new `spec` with rectangle moves and label changes, the applied `ops`, and warnings. Your TypeScript file stays unchanged. Rerouting an arrow triggers a warning. If the edit includes a color change or an added or deleted box, sync stops. Keep the edited scene in that case.

After `just build`, run the first [sample command](../examples/diagram.ts) and open the output in Excalidraw. Move and rename a box, then save the result as `edited.excalidraw`. The second command writes the revised definition as JSON. Warnings go to stderr.

```sh
node examples/diagram.ts > diagram.excalidraw
node examples/diagram.ts edited.excalidraw > updated.json
```

## Apply operations to an existing SVG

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

Reuse one editor across diagrams. The library returns results and warnings so the caller can decide whether to write a file. The implementation shares the [public API types](https://github.com/mizchi/excalictl/blob/main/src/types.ts). Depending on the input, `patch` returns `SourceResult` or `Result`. Use `"boxes" in result` to access coordinates in the original SVG or `"elements" in result` to access scene elements.
