#!/usr/bin/env node
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { parseCommand, usage, type Command } from "./command.ts";
import { searchIcons } from "./icons.ts";
import { searchLibrary } from "./library.ts";
import { openExcalidraw, openInBrowser } from "./open.ts";
import { serveLocal } from "./local.ts";
import { basename } from "node:path";
import type { LibraryEntry } from "./types.ts";
import { pathToFileURL } from "node:url";
import type { Scene, SourceResult, Result, Operation, Box, Change, Element } from "./types.ts";
import { check, maxBytes } from "./scene.ts";
import {
  openEditor,
  diffScenes,
  mergeScenes,
  graphSource,
  sceneToShapes,
  shapesToSvg,
} from "./index.ts";

type ErrorCode =
  | "USAGE"
  | "INPUT"
  | "EDITOR"
  | "PROCESSING"
  | "STRICT"
  | "OUTPUT_EXISTS"
  | "OPEN"
  | "OUTPUT";

type LocalReport = { localUrl: string; opened?: "local" };
type Summary =
  | { command: "open"; opened: "site" }
  | ({ command: "open" } & LocalReport)
  | { command: "icons"; icons: string[]; libraryItems?: LibraryEntry[] }
  | { command: "diff"; changes: Change[] }
  | { command: "patch" | "layout" | "sync"; out: string; boxes: Box[]; ops?: Operation[] }
  | ((LocalReport | { opened?: "scene" }) & {
      command: Exclude<Command, "diff" | "sync" | "icons">;
      out?: string;
      fidelity: Result["fidelity"];
      quality: Result["quality"];
      elements: (Pick<Element, "id" | "type" | "text"> & {
        container?: string;
        from?: string;
        to?: string;
      })[];
    });
export type CliReport = { schemaVersion: 1; warnings: string[]; visual?: Result["visual"] } & (
  | ({ ok: true } & Summary)
  | { ok: false; command?: string; error: { code: ErrorCode; message: string } }
);

interface Invocation {
  visual?: Result["visual"];
  command?: string;
  warnings: string[];
  stage: ErrorCode;
}

async function readInput(input: string, keepBom = false) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: keepBom });
  if (input === "-") {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      check(size <= maxBytes, "標準入力は 2 MiB までです");
      chunks.push(chunk);
    }
    return decoder.decode(Buffer.concat(chunks));
  }
  const file = statSync(input);
  check(file.isFile() && file.size <= maxBytes, "入力は 2 MiB 以下のファイルにしてください");
  return decoder.decode(readFileSync(input));
}

async function execute(args: string[], call: Invocation): Promise<Summary | undefined> {
  const parsed = parseCommand(args);
  if (!parsed) {
    console.log(
      usage +
        "\n入力のうち1つを - にすると標準入力から読みます。結果は標準出力に JSON v1、診断は標準エラーに出します。終了コードは成功時 0、失敗時 1 です。",
    );
    return;
  }
  const { command, paths, out, graph, editing, compare, profile, text } = parsed;
  call.command = command;
  const localEditor = async (json?: string): Promise<LocalReport> => {
    call.stage = "OPEN";
    const name = basename(out ?? paths[0] ?? "diagram");
    const session = await serveLocal({
      name: name === "-" ? "diagram" : name,
      json,
      warnings: call.warnings,
      strict: parsed.strict,
      visual: parsed.visual,
    });
    try {
      if (parsed.open) openInBrowser(session.url, out);
    } catch (err) {
      session.close();
      throw err;
    }
    console.error("ローカルエディタ " + session.url + "  （Ctrl+C で終了）");
    return { localUrl: session.url, ...(parsed.open && { opened: "local" as const }) };
  };
  if (command === "open" && !paths.length) {
    if (parsed.local) return { command, ...(await localEditor()) };
    call.stage = "OPEN";
    openExcalidraw();
    return { command, opened: "site" };
  }
  call.stage = "INPUT";
  const library = parsed.library ? await readInput(parsed.library) : undefined;
  if (command === "icons") {
    if (library === undefined) return { command, icons: searchIcons(paths[0]) };
    const libraryItems = searchLibrary(library, paths[0]);
    return { command, icons: libraryItems.map((e) => e.ref), libraryItems };
  }
  const sources: string[] = [];
  for (const [i, path] of paths.entries()) sources.push(await readInput(path, editing && i === 0));
  call.stage = "EDITOR";
  const editor = await openEditor();
  try {
    call.stage = "PROCESSING";
    const { warnings } = call;
    const scenes: Scene[] = [];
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
        if (command === "sync")
          result = await editor.sync(source, sources[1], { profile, library });
        else
          result = await editor.patch(source, command === "layout" ? [] : JSON.parse(sources[1]), {
            layout: command === "layout",
            profile,
            library,
          });
      } else {
        result = await editor.convert(source, { profile, text, visual: parsed.visual, library });
        call.visual = result.visual;
      }
      warnings.push(...result.warnings);
    }
    let sourceText =
      graph && (graph === "d2" || graph === "mmd") && result && "elements" in result
        ? graphSource(result.elements, graph)
        : undefined;
    if (parsed.plain && result && "elements" in result) {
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
    if (parsed.strict && warnings.length) {
      call.stage = "STRICT";
      throw new Error("--strict: 警告があるため中止しました");
    }
    if (command === "diff") {
      return { command, changes: diffScenes(scenes[0], scenes[1]) };
    }
    check(result, usage);
    if (out) {
      const data =
        sourceText ??
        (out.endsWith(".svg") ? result.svg : "json" in result ? result.json : undefined);
      check(data, "原本を保持する編集の出力は .svg にしてください");
      call.stage = "OUTPUT";
      writeFileSync(out, data, { flag: "wx" });
    }
    if ("boxes" in result) {
      check(out && (command === "patch" || command === "layout" || command === "sync"), usage);
      return { command, out, boxes: result.boxes, ops: result.ops };
    }
    check(command !== "sync", usage);
    const local = parsed.local ? await localEditor(result.json) : undefined;
    if (parsed.open && !local) {
      call.stage = "OPEN";
      openExcalidraw(result.json, out);
    }
    return {
      command,
      out,
      ...(local ?? (parsed.open ? { opened: "scene" as const } : {})),
      fidelity: result.fidelity === "exact" && warnings.length ? "approximate" : result.fidelity,
      quality: result.quality,
      elements: result.elements.map((e) => ({
        id: e.id,
        type: e.type,
        text: e.text,
        container: e.containerId ?? undefined,
        from: e.startBinding?.elementId,
        to: e.endBinding?.elementId,
      })),
    };
  } finally {
    await editor.close();
  }
}

function message(err: unknown) {
  return (err instanceof Error ? err.message : String(err))
    .split("\n")[0]
    .replace(/^page.evaluate: Error: /, "");
}

export async function main(args = process.argv.slice(2)) {
  const call: Invocation = { warnings: [], stage: "USAGE" };
  const print = (report: CliReport) =>
    console.log(JSON.stringify({ ...report, visual: call.visual }, null, 2));
  try {
    const summary = await execute(args, call);
    if (summary)
      print({
        schemaVersion: 1,
        ok: true,
        warnings: call.warnings,
        ...summary,
      });
  } catch (err) {
    const code =
      call.stage === "OUTPUT" && (err as NodeJS.ErrnoException)?.code === "EEXIST"
        ? "OUTPUT_EXISTS"
        : call.stage;
    print({
      schemaVersion: 1,
      ok: false,
      command: call.command,
      warnings: call.warnings,
      error: { code, message: message(err) },
    });
    throw err;
  }
}

export async function run() {
  await main().catch((err) => {
    console.error("ERROR " + message(err));
    process.exitCode = 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  await run();
