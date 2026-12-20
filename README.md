# <img src="docs/images/excalictl.png" width="36" height="36" align="center" alt=""> excalictl

**English** · [日本語](README.ja.md)

**excalictl is a CLI that uses the Excalidraw scene as a shared intermediate format so people and AI agents can take turns editing the same diagram.**

An agent can turn SVG source into a scene and save it as an `.excalidraw` file or embed it in an SVG. You can then move boxes and edit labels in Excalidraw. The agent can review your changes with `diff`, sync them back to the source with `sync`, and continue editing.

[Installation](#installation) · [Quick start](#quick-start) · [Agent skill](#agent-skill) · [CLI guide](docs/cli.md) · [Examples](docs/examples.md) · [Node.js API](docs/api.md) · [Contributing](CONTRIBUTING.md)

An agent can describe a connection with two labels and a single arrow. The compact profile turns each label into a box. Try this with `excalictl` installed.

```sh
excalictl lint - --profile compact --strict <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg">
  <text id="api" x="120" y="60">API</text>
  <text id="db" x="480" y="60">DB</text>
  <path data-edge="api->db"/>
</svg>
SVG
```

`lint` prints JSON without writing a file. Here `quality.editable` is `5` (two boxes, two labels, one arrow), `quality.connections.retained` is `1`, and `warnings` is `[]`.

## Installation

Use Node.js 24.11 or later and pnpm. In the directory containing your `package.json`, install the [npm package](https://www.npmjs.com/package/excalictl) and the Chromium build that Playwright uses for conversion and validation.

```sh
pnpm add -D --ignore-scripts excalictl@latest
pw=$(node -p 'require("./node_modules/excalictl/package.json").dependencies.playwright')
pnpm dlx "playwright@$pw" install chromium
export PATH="$PWD/node_modules/.bin:$PATH"
excalictl --help
```

Use the same shell for the following examples. After updating `excalictl`, repeat the Chromium installation step to match the package's Playwright version. The CLI runs locally and needs no AI API key.

## Quick start

Turn the [compact source](examples/loop.compact.svg) for this [code review workflow](examples/loop.svg) into a slide-ready SVG, then open it in the local editor.

```sh
excalictl convert node_modules/excalictl/examples/loop.compact.svg loop.svg --profile compact --visual --strict &&
  excalictl open loop.svg --local
```

![The local editor previewing loop.svg, with a code review loop and controls to edit and save the diagram](docs/images/local-preview.png)

1. Check the JSON from `convert`. This example returns `21` for `quality.editable` and `[]` for `warnings`. The `--visual` flag checks for overlapping or clipped text. With `--strict`, any warning about data loss or rendering stops the command before it writes a file.
2. In the browser, select **編集** (Edit). Move a box or double-click a label to change its text. Select **プレビュー** (Preview) to fit the diagram on screen.
3. Select **.excalidraw 保存** (Save .excalidraw) to download `loop.edited.excalidraw`. **There is no autosave.** Check the download before pressing Ctrl+C in the terminal to stop the server.

Move the downloaded file into your working directory and convert it back to SVG. If you used **SVG 保存** (Save SVG) in the browser, you already have `loop.edited.svg` and can skip this command.

```sh
excalictl convert loop.edited.excalidraw loop.edited.svg --visual --strict
```

Embed the result with `![Code review workflow](loop.edited.svg)`. The SVG contains the scene, so you can reopen it in Excalidraw. The CLI refuses to overwrite existing files. Use new output names when repeating an example.

**Keep the source and the edited scene.** `sync` can apply label changes and rectangle moves to the source. It stops on unsupported edits such as deleting a shape. Importing an SVG from another tool can change fonts, approximate paths, or turn some elements into PNGs. Read the [input and fidelity guide](docs/cli.md#input-formats-and-fidelity) before converting.

## Agent skill

Starting with `excalictl@0.1.2`, the package includes an [agent skill](skills/excalictl/SKILL.md) that explains how to choose an input format, interpret warnings, and sync manual edits back to the source. The skill is optional.

If pnpm lists `skills` for `excalictl` under packages awaiting approval, run `pnpm approve`. Review the requested permissions and select the skill you want. pnpm creates a link at `.agents/skills/excalictl` for Codex.

To copy the skill into your project, use the [skills CLI](https://github.com/vercel-labs/skills). For Claude Code, replace `codex` with `claude-code`.

```sh
pnpm dlx skills@1.11.0 add ./node_modules/excalictl/skills/excalictl --project --agent codex --copy --no-lockfile
```

To refresh a copy, rerun the command after updating the package. In a new Codex session, try this prompt.

> Use $excalictl to draw the flow from the Order API to the database. Keep both the source and an editable SVG. Check that the labels don't overlap and the arrows stay connected.

Follow the [worked example](docs/cli.md#example-workflow) to insert a Redis cache between two boxes, edit a label in the browser, and apply the change to the original SVG with `diff` and `sync`.

## Node.js API

The same workflow is available in TypeScript. Run this example as an ES module in a project with `excalictl` installed.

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

## Guides

| Task                                                        | Guide                                                                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Validate, convert, patch, or merge a diagram                | [CLI commands](docs/cli.md#commands) and [JSON output](docs/cli.md#calling-the-cli-from-an-agent)                                                                     |
| Check text layout and edit a diagram locally                | [Visual checks](docs/cli.md#visual-checks) and [local editing](docs/cli.md#local-preview-and-editing)                                                                 |
| Prepare slides with named icons or an `.excalidrawlib` file | [Diagram gallery](docs/examples.md), [icons](docs/examples.md#named-icons), [libraries](docs/examples.md#excalidraw-libraries), and [slides](docs/examples.md#slides) |
| Work with typed shapes or diagrams                          | [Node.js API](docs/api.md)                                                                                                                                            |
| Report a bug, test a patch, or prepare a release            | [Contributing](CONTRIBUTING.md)                                                                                                                                       |

## License

[MIT](LICENSE). The package includes the [Lucide license](examples/LUCIDE-LICENSE.txt). Product logos may be subject to trademark restrictions.

## Reference projects

- [Excalidraw](https://github.com/excalidraw/excalidraw) provides the scene format, editor, and SVG renderer.
- [vlmkit](https://github.com/mizchi/vlmkit) checks text placement and contrast in the rendered diagram.
- [Lucide](https://github.com/lucide-icons/lucide) supplies editable outline icons. [SVG Logos](https://github.com/gilbarbara/logos) supplies full-color logos.
