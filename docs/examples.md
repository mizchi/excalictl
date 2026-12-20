# Diagram examples and slides

**English** · [日本語](examples.ja.md) · [README](../README.md) · [CLI](cli.md) · [Node.js API](api.md) · [Contributing](../CONTRIBUTING.md)

After [installation](../README.md#installation), try the bundled examples from your project root. Some generators require a repository checkout. See [input formats and fidelity](cli.md#input-formats-and-fidelity) for what to check before saving.

[Gallery](#gallery) · [Named icons](#named-icons) · [Excalidraw libraries](#excalidraw-libraries) · [Slides](#slides)

## Gallery

The npm package includes these eight examples. All 13 elements in the decision diagram remain editable, although fonts and arrowheads change. Check `warnings` in the `lint` report. Run `convert` if those changes are acceptable.

```sh
excalictl lint node_modules/excalictl/examples/patterns/decision.svg
excalictl convert node_modules/excalictl/examples/patterns/decision.svg decision.excalidraw
```

| [Decision diagram](../examples/patterns/decision.svg)                      | [Sequence diagram](../examples/patterns/sequence.svg)                                   |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Two branches from a decision diamond](../examples/patterns/decision.svg) | ![Requests and responses between three participants](../examples/patterns/sequence.svg) |
| [Sets](../examples/patterns/sets.svg)                                      | [Orbits](../examples/patterns/orbits.svg)                                               |
| ![Overlapping translucent circles](../examples/patterns/sets.svg)          | ![Rotated ellipses with a common center](../examples/patterns/orbits.svg)               |
| [Time series](../examples/patterns/series.svg)                             | [Donut chart](../examples/patterns/allocation.svg)                                      |
| ![A curve plotted against a baseline](../examples/patterns/series.svg)     | ![Arcs representing proportions](../examples/patterns/allocation.svg)                   |
| [Chip and traces](../examples/patterns/circuit.svg)                        | [Stacked cards](../examples/patterns/cards.svg)                                         |
| ![Individually editable traces](../examples/patterns/circuit.svg)          | ![Rotated rectangles and a signature](../examples/patterns/cards.svg)                   |

In the decision diagram, moving a box moves the attached arrow ends. The sequence diagram uses independent arrows so each event stays at its position on the timeline. You can edit chart shapes, but changing a number does not recalculate the chart.

### Copy a diagram from the gallery

In a [local checkout](../CONTRIBUTING.md#local-setup), use the [gallery generator](../examples/patterns.ts) to put all eight examples on one canvas with editing tips. Open `patterns.excalidraw` and select an individual diagram to copy it without the surrounding notes.

```sh
node examples/patterns.ts > patterns.svg &&
  just cli convert patterns.svg patterns.excalidraw
```

## Named icons

Run `excalictl icons database` to find icon names. In regular SVG and compact source, set `data-icon` on an empty `use` element. Save this example as `icons.source.svg`. The CLI resolves names locally during conversion. Use the converted SVG on your slide.

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <use id="db" data-icon="lucide:database" x="20" y="20" data-size="64" stroke="#194acb"/>
  <use id="cache" data-icon="logos:redis" x="160" y="20" data-size="64"/>
</svg>
```

```sh
excalictl lint icons.source.svg --visual
# Save if you accept the curve approximation and PNG logo.
excalictl convert icons.source.svg icons.svg --visual &&
  excalictl lint icons.svg --visual --strict
```

- Give each icon a unique `id`. The coordinates `x` and `y` locate the top left of a square. Set its side length with `data-size` (8–512 px, default 48). The icon retains its aspect ratio and sits in the center. Each source can contain up to 32 icons. External URLs are rejected.
- [Lucide](https://github.com/lucide-icons/lucide) icons become groups of editable lines, ellipses, and other shapes. Set a single color with `stroke`. Curves, line caps, and rounded corners are approximations. The package includes the [license](../examples/LUCIDE-LICENSE.txt).
- [SVG Logos](https://github.com/gilbarbara/logos) icons become embedded PNGs to retain their colors. You can move and resize a logo, but its internal paths are no longer editable. The CLI rejects logos that render as blank images. Check trademark restrictions before using a logo.
- Both sets produce self-contained output. Keep the source if you want to replace icons by name. Conversion produces warnings, so `--strict` will stop before saving.

In TypeScript, use `searchIcons("database")` to find candidates. Represent an icon as `{ type: "icon", id: "db", name: "lucide:database", x: 20, y: 20, size: 64 }`.

## Excalidraw libraries

Use `--library` with one local v2 `.excalidrawlib` file. Replace `symbols.excalidrawlib` with your filename. Omit the search term to list all items.

```sh
excalictl icons --library symbols.excalidrawlib
excalictl icons database --library symbols.excalidrawlib
```

Copy `libraryItems[].ref` to `data-icon` in regular or compact SVG source. This example uses the same item twice, once by ID (`database`) and once by display name (`lucide:database`). Substitute your own references and save the file as `replication.source.svg`. An exact ID match takes precedence. If several items share the requested name, the CLI stops and asks for an ID.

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

To generate a sample library, run [`just icons`](../examples/icons.ts) in a [local checkout](../CONTRIBUTING.md#local-setup). Use `test-results/icons/lucide.excalidrawlib` in place of `symbols.excalidrawlib` above. The generator also writes a more detailed replication diagram. Its labels and arrowheads trigger conversion warnings, so review `test-results/icons/replication.json` before reusing it.

Each placement gets a copy of the item's shapes, text, arrow connections, and groups. For example, an element named `box` in `writer` becomes `writer.box`. You can edit the resulting SVG or `.excalidraw` without the library. To pick up library changes, convert the original source again. Edits to the output leave the library untouched.

The library size limit is 2 MiB. An SVG cannot direct the CLI to open a file or URL. At conversion time, the CLI rejects unsupported items such as images, external links, and broken connections. It warns when it cannot preserve data such as an unfinished drawing point. With `--strict`, any warning prevents output.

In TypeScript, call `searchLibrary(library, "database")` and pass the same file's **JSON string** to `editor.convert(source, { library })`. For an `icon` in `shapesToSvg`, use the search result's `ref` as its `name`.

## Slides

The [slide examples](../examples/slides.ts) tell the story of a checkout redesign in 12 slides. When asking an agent for a diagram, specify whether it fills the slide or sits beside text. Shrinking the wide decision diagram to fit a text column reduces its smallest label to about 12.5 px. Arranging the same elements vertically brings it up to about 24.5 px.

| Placement on a 1280 × 720 slide | Examples                                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Full width below the title      | Latency breakdown, before-and-after comparison, sequence diagram, decision diagram, Gantt chart, line chart, decision table |
| Beside the text                 | Horizontal bars, priority matrix, layered diagram, 100-dot chart, cycle, vertical decision diagram                          |

[Set up a local checkout](../CONTRIBUTING.md#local-setup) before running these examples.

```sh
just slides
just cli lint test-results/slides/figures/decision-split.svg --visual --strict
```

The [generator](../examples/build-slides.ts) updates `test-results/slides/`. You can also download the `slide-examples` artifact from CI. Copy files elsewhere before editing them by hand.

- Open `index.html` to compare diagrams and label sizes and download individual figures.
- `deck.md` is the main deck. `fit.md` compares two layouts at the same width. Embed a diagram in Markdown with `![Price check](figures/decision-split.svg)`.
- `figures/` contains SVGs with embedded scenes. `scenes/` holds Excalidraw JSON, `source/` the original SVGs, and `png/` double-resolution images. Keep the SVG or JSON for editing.
- `report.json` records estimated label sizes, editable element counts, warnings about changes such as fonts and arrowheads, and visual findings. The generator reads the embedded scenes back to check them. Sequence arrows and matrix axes are fixed lines and do not follow boxes.

These estimates assume a one-line title and a 1136 × 516 px image area at full width or 574 × 516 px beside text. The generator stops if the smallest label in the selected layout falls below 20 px. This threshold is specific to the samples. The CLI's `--visual` check cannot predict scaling in your slide layout.

If a sibling checkout of [explainer](https://github.com/mizchi/explainer) supports local SVGs, build standalone HTML slides with the commands below. The slides display images. You can edit the exported `slide-NN.svg` files in Excalidraw.

```sh
builder=../explainer/skills/d2-slides/assets/build-deck.mjs
node "$builder" test-results/slides/deck.md --out test-results/slides/built
node "$builder" test-results/slides/fit.md --out test-results/slides/fit
```
