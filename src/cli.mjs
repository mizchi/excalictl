#!/usr/bin/env node
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { check, maxBytes } from "./scene.mjs";
import { openEditor, diffScenes, mergeScenes, graphSource } from "./index.mjs";

const usage =
  "lint IN | validate IN | convert IN OUT | edit IN OUT --text ID=TEXT [--profile compact|import] | diff BASE NEXT | merge BASE LEFT RIGHT OUT | patch IN OPS.json OUT | layout IN OUT.svg | sync ORIGINAL.svg EDITED OUT.svg [--strict]";

function readInput(input, keepBom = false) {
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
    options: { text: { type: "string" }, strict: { type: "boolean" }, profile: { type: "string" } },
  });
  const [action, ...paths] = positionals;
  if (action === "help") {
    console.log(usage);
    return;
  }
  const command = action === "lint" ? "validate" : action;
  const count = {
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
  if (out)
    check(
      graph || /\.(?:svg|excalidraw)$/.test(out),
      "出力は .svg または .excalidraw、convert の場合は .mmd / .d2 も指定できます",
    );
  const sources = paths.map((p, i) => readInput(p, editing && i === 0));
  const editor = await openEditor();
  try {
    const warnings = [],
      scenes = [];
    if (compare) {
      for (const [i, source] of sources.entries()) {
        const input = await editor.convert(source, { nativeOnly: true });
        warnings.push(...input.warnings.map((w) => paths[i] + " / " + w));
        scenes.push(JSON.parse(input.json));
      }
    }
    let result;
    if (command !== "diff") {
      const source = compare ? JSON.stringify(mergeScenes(...scenes)) : sources[0];
      if (command === "sync") result = await editor.sync(source, sources[1], values);
      else if (editing)
        result = await editor.patch(source, command === "layout" ? [] : JSON.parse(sources[1]), {
          layout: command === "layout",
          profile: values.profile,
        });
      else result = await editor.convert(source, values);
      warnings.push(...result.warnings);
    }
    const sourceText = graph && graphSource(result.elements, graph);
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
      console.log(JSON.stringify({ warnings, changes: diffScenes(...scenes) }, null, 2));
      return;
    }
    const { svg, json, elements, quality, boxes } = result;
    if (out?.endsWith(".excalidraw")) check(json, "原本を保持する編集の出力は .svg にしてください");
    if (out)
      writeFileSync(out, graph ? sourceText : out.endsWith(".svg") ? svg : json, { flag: "wx" });
    console.log(
      JSON.stringify(
        {
          out,
          quality,
          warnings,
          boxes,
          ops: result.ops,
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
