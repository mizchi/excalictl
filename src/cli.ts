#!/usr/bin/env node
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { Scene, SourceResult, Result, Operation } from "./types.ts";
import { check, maxBytes } from "./scene.ts";
import {
  openEditor,
  diffScenes,
  mergeScenes,
  graphSource,
  sceneToShapes,
  shapesToSvg,
} from "./index.ts";

const usage =
  "lint IN | validate IN | convert IN OUT [--plain] | edit IN OUT --text ID=TEXT [--profile compact|import] | diff BASE NEXT | merge BASE LEFT RIGHT OUT | patch IN OPS.json OUT | layout IN OUT.svg | sync ORIGINAL.svg EDITED OUT.svg [--strict]";

function readInput(input: string, keepBom = false) {
  const file = statSync(input);
  check(file.isFile() && file.size <= maxBytes, "入力は 2 MiB 以下のファイルにしてください");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: keepBom }).decode(readFileSync(input));
}

export async function main(args = process.argv.slice(2)) {
  if (args.includes("--help")) {
    console.log(usage);
    return;
  }
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      text: { type: "string" },
      strict: { type: "boolean" },
      profile: { type: "string" },
      plain: { type: "boolean" },
    },
  });
  const [action, ...paths] = positionals;
  if (action === "help") {
    console.log(usage);
    return;
  }
  const command = action === "lint" ? "validate" : action;
  const count: Record<string, number> = {
    validate: 1,
    convert: 2,
    edit: 2,
    diff: 2,
    merge: 4,
    patch: 3,
    layout: 2,
    sync: 3,
  };
  const editing = ["patch", "layout", "sync"].includes(command);
  const compare = command === "diff" || command === "merge";
  check(
    paths.length === count[command] &&
      !(compare && values.profile !== undefined) &&
      (command === "edit") === (values.text !== undefined),
    usage,
  );
  const out = ["convert", "edit", "merge"].includes(command) || editing ? paths.pop() : undefined;
  const graph = command === "convert" && out?.match(/\.(mmd|d2)$/)?.[1];
  check(
    !values.plain || (command === "convert" && out?.endsWith(".svg")),
    "--plain は convert IN OUT.svg のみ指定できます",
  );
  if (out)
    check(
      graph || /\.(?:svg|excalidraw)$/.test(out),
      "出力は .svg または .excalidraw、convert の場合は .mmd / .d2 も指定できます",
    );
  const { profile, text } = values;
  check(
    profile === undefined || profile === "compact" || (!editing && profile === "import"),
    usage,
  );
  const sources = paths.map((p, i) => readInput(p, editing && i === 0));
  const editor = await openEditor();
  try {
    const warnings: string[] = [],
      scenes: Scene[] = [];
    if (compare) {
      for (const [i, source] of sources.entries()) {
        const input = await editor.convert(source, { nativeOnly: true });
        warnings.push(...input.warnings.map((w) => paths[i] + " / " + w));
        scenes.push(JSON.parse(input.json));
      }
    }
    let result: Result | (SourceResult & { ops?: Operation[] }) | undefined;
    if (command !== "diff") {
      const source = compare
        ? JSON.stringify(mergeScenes(scenes[0], scenes[1], scenes[2]))
        : sources[0];
      if (editing) {
        check(profile !== "import", usage);
        if (command === "sync") result = await editor.sync(source, sources[1], { profile });
        else
          result = await editor.patch(source, command === "layout" ? [] : JSON.parse(sources[1]), {
            layout: command === "layout",
            profile,
          });
      } else result = await editor.convert(source, { profile, text });
      warnings.push(...result.warnings);
    }
    let sourceText =
      graph && (graph === "d2" || graph === "mmd") && result && "elements" in result
        ? graphSource(result.elements, graph)
        : undefined;
    if (values.plain && result && "elements" in result) {
      const { shapes, warnings: losses } = sceneToShapes(JSON.parse(result.json));
      sourceText = shapesToSvg(shapes);
      const readback = await editor.convert(sourceText);
      warnings.push(...losses, ...readback.warnings.filter((w) => !warnings.includes(w)));
      if (result.fidelity === "rasterized") readback.fidelity = "rasterized";
      result = readback;
    }
    if (graph)
      warnings.push(
        "graph: 箱の ID、ラベル、接続を出力します。配置、書式、グループ、辺の ID、編集履歴は失われます",
      );
    const grouped = Map.groupBy(warnings, (w) => w.slice(w.indexOf(": ") + 2));
    for (const [message, entries] of grouped) {
      const ids = entries.map((w) => w.slice(0, w.indexOf(": ")));
      console.error("WARN [" + ids.join(", ") + "] " + message);
    }
    check(!values.strict || !warnings.length, "--strict: 警告があるため中止しました");
    if (command === "diff") {
      console.log(JSON.stringify({ warnings, changes: diffScenes(scenes[0], scenes[1]) }, null, 2));
      return;
    }
    check(result, usage);
    const { svg } = result;
    const { json, elements, quality } =
      "elements" in result ? result : { json: undefined, elements: undefined, quality: undefined };
    const { boxes, ops } = "boxes" in result ? result : { boxes: undefined, ops: undefined };
    if (out) {
      const data = sourceText ?? (out.endsWith(".svg") ? svg : json);
      check(data, "原本を保持する編集の出力は .svg にしてください");
      writeFileSync(out, data, { flag: "wx" });
    }
    console.log(
      JSON.stringify(
        {
          out,
          fidelity:
            "fidelity" in result
              ? result.fidelity === "exact" && warnings.length
                ? "approximate"
                : result.fidelity
              : undefined,
          quality,
          warnings,
          boxes,
          ops,
          elements: elements?.map((e) => ({
            id: e.id,
            type: e.type,
            text: e.text,
            container: e.containerId ?? undefined,
            from: e.startBinding?.elementId,
            to: e.endBinding?.elementId,
          })),
        },
        null,
        2,
      ),
    );
  } finally {
    await editor.close();
  }
}

export async function run() {
  await main().catch((err) => {
    console.error("ERROR " + err.message.split("\n")[0].replace(/^page.evaluate: Error: /, ""));
    process.exitCode = 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  await run();
