# CLI guide

**English** · [日本語](cli.ja.md) · [README](../README.md) · [Examples](examples.md) · [Node.js API](api.md) · [Contributing](../CONTRIBUTING.md)

Run these examples from your project root after [installation](../README.md#installation). They assume `node_modules/.bin` is on your `PATH`.

[Example workflow](#example-workflow) · [Commands](#commands) · [Local editor](#local-preview-and-editing) · [Visual checks](#visual-checks) · [JSON output](#calling-the-cli-from-an-agent) · [Layout](#patches-and-layout) · [Input formats](#input-formats-and-fidelity)

## Example workflow

> Use `excalictl` to check `order.compact.svg` and insert Redis between the Order API and the database. Keep the existing box positions and IDs. Save the revised SVG source and the editable Excalidraw diagram as separate files. Check for overlapping or clipped text with `--visual --strict` before and after conversion. If a warning appears, stop and tell me which elements it affects and why.

### 1. Inspect the source and find the arrow ID

Save this example as `order.compact.svg`. With `--profile compact`, each `text` element with an ID becomes a box centered at `x` and `y`. The `data-edge` attribute identifies the two ends of an arrow. Open the converted diagram to see the boxes and arrows.

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <text id="api" x="120" y="60">Order API</text>
  <text id="db" x="680" y="60">DB</text>
  <path data-edge="api->db"/>
</svg>
```

```sh
excalictl lint order.compact.svg --profile compact --visual --strict
```

`lint` converts the source to an Excalidraw scene and reads it back to check editability and connections. Here `quality.editable` is 5, counting two boxes, two labels, and one arrow. Look for the arrow ID `api->db` in `elements`.

### 2. Insert Redis and export to Excalidraw

Pass a JSON array of operations to `patch` on standard input. The first command saves the revised source as `cached.compact.svg`. If it succeeds, `convert` writes `review.excalidraw`.

```sh
printf '%s\n' '[["insert", "api->db", "cache", "Redis"]]' |
  excalictl patch order.compact.svg - cached.compact.svg --profile compact --strict &&
  excalictl convert cached.compact.svg review.excalidraw --profile compact --visual --strict
```

Check that `quality.connections.retained` is 2 and `elements` includes both `api->cache` and `cache->db`. These are the two arrows that replaced the original connection.

**With `--strict`, a single warning prevents the command from writing its output file.** Have the agent read `warnings` and explain what would be lost.

### 3. Sync manual edits back to the source

```sh
excalictl open review.excalidraw --local
```

Select **編集** (Edit), rename DB to PostgreSQL, then click **.excalidraw 保存**. Move `review.edited.excalidraw` into the working directory and stop the server with Ctrl+C. Use `diff` to review the changes and `sync` to apply them. The first argument to `sync` is `cached.compact.svg`, the source used to produce the diagram you edited.

```sh
excalictl diff review.excalidraw review.edited.excalidraw &&
  excalictl sync cached.compact.svg review.edited.excalidraw updated.compact.svg --profile compact --strict &&
  excalictl convert updated.compact.svg updated.svg --profile compact --visual --strict
```

If you only changed the label, `sync` returns `[["text", "db", "PostgreSQL"]]` in `ops`. Use `updated.compact.svg` for the next edit and `updated.svg` for your slides.

`sync` supports moving rectangles and changing text. It warns when moving a box requires rerouting an arrow. If the source cannot represent an edit, such as a color change or a deleted shape, `sync` stops without saving. Keep `review.edited.excalidraw` or preserve the entire scene with `excalictl convert review.edited.excalidraw review.edited.svg`.

## Commands

`IN` is an input file and `OUT` is a new output path. For `convert`, use `.svg` to embed the scene in an SVG, or `.excalidraw` for Excalidraw JSON. Keep both your original source and the file you edited.

| Command                            | Behavior                                                                                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icons QUERY`                      | Search the bundled icon sets by substring. The CLI returns matches in `icons` without starting Chromium.                                                                      |
| `open [IN]`                        | Open Excalidraw in the default browser. If you supply a diagram, the CLI validates it first.                                                                                  |
| `icons [QUERY] --library FILE`     | Search a local `.excalidrawlib` by ID or display name. Omit the query to list all items.                                                                                      |
| `lint IN` or `validate IN`         | Convert and read back through the SDK. Report text, connections at both ends, images, warnings, and IDs as JSON.                                                              |
| `convert IN OUT`                   | Write an SVG with an embedded scene or Excalidraw JSON. Simple directed graphs can also be exported to `.mmd` or `.d2`, losing layout and formatting.                         |
| `convert IN OUT.svg --plain`       | Produce an SVG without an embedded scene. Before saving, check that the CLI can convert the result again.                                                                     |
| `edit IN OUT --text 'id=value'`    | Replace a single line of text and regenerate the drawing and scene.                                                                                                           |
| `patch IN OPS.json OUT`            | Apply operations to a source SVG or to a scene. For a source SVG, edit only the relevant parts. For an embedded scene or `.excalidraw`, update the scene and render it again. |
| `layout IN OUT.svg`                | Resolve relative layout constraints and update box and edge coordinates in the source.                                                                                        |
| `sync ORIGINAL.svg EDITED OUT.svg` | Apply rectangle moves and label changes from the editor to the original SVG. Reuse `ops` from stdout with `patch`.                                                            |
| `diff BASE NEXT`                   | Compare scenes by element ID, ignoring timestamps, random values, and centering adjustments caused by text length.                                                            |
| `merge BASE LEFT RIGHT OUT`        | Merge three scenes property by property. Conflicting edits stop the merge with exit code 1.                                                                                   |

### Local preview and editing

```sh
# Open a bundled example
excalictl open node_modules/excalictl/examples/loop.compact.svg --profile compact --local

# Start with a blank canvas
excalictl --local

# Save a file before opening it
excalictl convert input.svg input.excalidraw --local --visual
```

An existing diagram opens in preview mode. Select **編集** (Edit) to move shapes or double-click a label to change its text. **プレビュー** (Preview) fits the diagram to the window. The browser downloads each save as a new file, leaving the source and conversion output intact.

- **SVG 保存** downloads `*.edited.svg` with an embedded scene. **.excalidraw 保存** or Ctrl+S / ⌘+S downloads `*.edited.excalidraw`. Both work with `diff` and `sync`.
- Before downloading, the CLI checks that it can read the file back. Starting with `--visual` adds a rendering check. Review any warnings. With `--strict`, warnings prevent saving.
- If validation fails or the CLI stops early, select **未検証のコピーを退避** (Download an unverified backup) to keep `*.backup.excalidraw`. Open it in Excalidraw to correct any unsupported content.

The server listens only on `127.0.0.1` and serves the diagram, editor, and fonts locally. The URL contains no diagram data. There is no autosave. **Save before reloading or closing the page**, then press Ctrl+C in the terminal to stop the server.

For an integration such as explainer, run `excalictl open review.svg --local --no-open`. Read `localUrl` from the JSON on stdout and keep the child process running while you need the editor. Other processes on the same computer can read the diagram if they know the URL. Keep it private. Omitting `--no-open` launches the default browser and returns `opened: "local"`. You cannot combine `--local` and `--open`.

### Editing on excalidraw.com

```sh
excalictl --open
excalictl open review.excalidraw
excalictl convert node_modules/excalictl/examples/loop.compact.svg review.svg --profile compact --strict --open
```

`--open` alone opens [Excalidraw](https://excalidraw.com/). `open IN` opens a diagram without writing a file. Add `--open` to `convert`, `edit`, or `merge` to open the result after saving. With `lint` or `validate`, the browser opens after validation. A failed save or a warning in strict mode prevents launch. Save browser edits separately.

To match [Excalidraw's loader](https://github.com/excalidraw/excalidraw/blob/master/excalidraw-app/App.tsx), the CLI puts the scene JSON in the URL fragment after `#url=`. The CLI does not upload the diagram to a sharing server. Scripts on the site can read it, and the URL can remain in browser history or process arguments. **Use the local editor for confidential diagrams.**

On success, `opened` is `site` for the website alone or `scene` for a diagram. This confirms that the OS accepted the launch command. If the URL is too long or the browser cannot load it, drag the saved `.excalidraw` file or SVG with an embedded scene onto the site.

### Visual checks

```sh
excalictl lint review.excalidraw --visual --strict
```

Use `--visual` with `open IN`, `lint`, `validate`, `convert`, or `edit`. Chromium renders the SVG produced by Excalidraw, then [vlmkit](https://github.com/mizchi/vlmkit) checks text placement and background colors. During conversion the check runs before saving. Plain SVG (`--plain`), Mermaid, and D2 exports do not support this flag.

| Result            | What to check                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `visual.textRuns` | Number of rendered text runs. For diagrams without text, the check looks for nearly blank output.                                            |
| `visual.findings` | Each finding gives the issue in `kind`, the affected element in `selector`, and the reason in `message`. Findings also appear in `warnings`. |
| `--strict`        | Clipping, overlap, low contrast, and other warnings trigger exit code 1. You can still read `visual` on a strict-mode failure.               |

`text-collision` means two labels overlap. `text-clipped` means text extends beyond the visible area. `container-protrusion` means a label extends outside its rectangle. Adjust the source coordinates or text and check again. In Node.js, use `editor.lint(source, { visual: true })`.

The check uses the diagram as rendered by Excalidraw. It compares text bounding boxes and samples the background at the center of each box with the text removed. It can miss overflow in rotated boxes, lines crossing text, incorrect arrow directions, and variations in color. Inspect the result at the intended display size.

### Calling the CLI from an agent

Spawn `excalictl` with an argument array. Paths are relative to the caller's working directory. Replace one input path with `-` to read UTF-8 from stdin. This example pipes the bundled source into the validator.

```sh
excalictl validate - --profile compact --strict < node_modules/excalictl/examples/loop.compact.svg
```

Except for help, stdout contains one JSON object. Human-readable diagnostics go to stderr. TypeScript callers can use `import type { CliReport } from "excalictl/cli"`.

| Condition   | Response                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| All reports | `schemaVersion: 1`, `ok`, and `warnings: string[]`. Once arguments have been parsed, `command` identifies the command.                                                                     |
| Exit code 0 | `ok: true`. Validation and conversion return `quality`, `fidelity`, and `elements`. Source edits return `boxes`, sync returns `ops`, and diffs return `changes`. The output path is `out`. |
| Exit code 1 | `ok: false`, `error.code`, and `error.message`. You can still read `warnings` if a warning stopped the command.                                                                            |

1. Check the exit code and `ok`. Treat launch failures, missing JSON, and unknown `schemaVersion` values as failures.
2. Read `warnings` even on success. Use `--strict` to stop on warnings. Rechecking a converted diagram cannot recover formatting lost during conversion.
3. With `lint` and `convert`, inspect `quality` for retained text and connections, and for image IDs. The `fidelity` value describes this operation. `exact` means no warnings within the supported subset. `approximate` flags changes such as approximations or recalculated margins. `rasterized` means one or more elements became PNGs. The CLI does not compare pixels.

Use `error.code` to distinguish invalid arguments (`USAGE`), input errors (`INPUT`), failure to start Chromium (`EDITOR`), validation or conversion errors (`PROCESSING`), and warnings in strict mode (`STRICT`). An existing destination returns `OUTPUT_EXISTS` and other write errors return `OUTPUT`. If the server or browser fails to start (`OPEN`), any file already saved remains on disk.

### Patches and layout

- `["move", id, dx, dy]` moves a rectangle by an offset. Moving a constrained box adds `data-fixed="true"` to the source so later layout passes leave it in place.
- `["text", id, text]` updates a text element or a labeled box. The CLI escapes XML special characters.
- `["insert", edgeId, id, text]` splits an edge and inserts a labeled rectangle between the two endpoints.
- `["add", id, text, direction, target, gap]` creates a rectangle near another box. `["place", id, direction, target, gap]` sets the same constraint on an existing rectangle.
- Directions are `right-of`, `left-of`, `below`, and `above`. The gap is the distance between box edges. The SVG source retains the constraints. The native scene receives the calculated coordinates.

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 160">
  <rect id="api" x="20" y="40" width="120" height="56"/>
  <rect id="db" data-right-of="api" data-gap="80" width="120" height="56"/>
  <path data-edge="api->db"/>
</svg>
```

Apply one direction per box to a top-level rectangle with an ID or to a rectangle and text inside `g data-node="…"`. Layout reserves space for fixed boxes first, then follows dependencies. If boxes overlap, it looks for a nearby gap perpendicular to the requested direction. It rejects cycles and unknown references and expands the existing `viewBox` as needed. Obstacle routing, automatic text wrapping, and moving arbitrary groups are unsupported.

## Input formats and fidelity

| Input                                          | How to handle it                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Compact source](../examples/loop.compact.svg) | Use `--profile compact`. Text with an ID becomes a box. Text without an ID becomes a note.                                                                                           |
| [Regular SVG](../examples/service.svg)         | Use `patch` for direct text and coordinate edits, or `convert` to produce an Excalidraw scene.                                                                                       |
| SVG from Mermaid, D2, Vega, or a similar tool  | Inspect it with `lint --profile import`. Check warnings about path approximation, expanded groups, detached connections, or PNG conversion before using the same profile to convert. |
| `.excalidraw` or SVG with an embedded scene    | Read the editable scene. The SDK redraws the entire diagram after edits. `diff` and `merge` compare these two formats.                                                               |

For example, if another tool exported `diagram.svg`, inspect `warnings` and `quality` first.

```sh
excalictl lint diagram.svg --profile import --visual
```

If you accept the reported changes, convert with the same profile and open the result.

```sh
excalictl convert diagram.svg diagram.excalidraw --profile import --visual &&
  excalictl open diagram.excalidraw --local
```

For regular SVG, `patch` checks the structure with the DOM and writes only changed attributes and text back into the original source. It preserves the UTF-8 BOM, line endings, comments, quote style, and some CSS, gradients, and local references. An empty operation array `[]` leaves the bytes unchanged.

Conversion supports basic shapes with solid colors, text, lines, paths, translations, and rotation of some shapes. It rejects unsupported elements, scripts, event handlers, and external references. The checks are specific to diagram editing. Use a dedicated sanitizer before embedding arbitrary SVG in a web page.

Limits are 2 MiB each for input, output, and the decompressed scene, 500 editable elements, and 250 operations per patch. Tested with Excalidraw 0.18.1.
