import { isDeepStrictEqual } from "node:util";
import { build } from "esbuild";
import { chromium } from "playwright";
import { iconAssets } from "./icons.ts";
import { check, checkFiles, checkItems, checkScene, decode, maxBytes, validText } from "./scene.ts";

import { diffScenes, mergeScenes } from "./merge.ts";
export { diffScenes, mergeScenes };
export { searchIcons } from "./icons.ts";
export { searchLibrary } from "./library.ts";
export { graphSource } from "./graph.ts";
export { shapesToSvg, sceneToShapes, type Shape } from "./shapes.ts";
export { defineDiagram, type DiagramNode, type DiagramSpec } from "./diagram.ts";
import { validateOps } from "./layout.ts";

import type {
  ConvertOptions,
  PatchOptions,
  SyncOptions,
  Editor,
  SceneSdk,
  Drawing,
  Scene,
  Rename,
  Operation,
  Item,
} from "./types.ts";
export type {
  PatchOptions,
  SyncOptions,
  Box,
  Change,
  ConvertOptions,
  Direction,
  Editor,
  Element,
  Fidelity,
  IconShape,
  LibraryEntry,
  Operation,
  Quality,
  VisualReport,
  Result,
  Scene,
  SourceResult,
} from "./types.ts";

declare const sdk: SceneSdk & typeof import("./browser.ts");

function bindingId(value: unknown) {
  return value && typeof value === "object" && "elementId" in value ? value.elementId : undefined;
}

export async function openEditor(): Promise<Editor> {
  const { outputFiles } = await build({
    stdin: {
      contents: `export {convertToExcalidrawElements, restoreElements, exportToSvg, getCommonBounds, loadFromBlob, newElementWith, serializeAsJSON} from "@excalidraw/excalidraw";
      export * from "./browser";`,
      resolveDir: import.meta.dirname,
    },
    write: false,
    bundle: true,
    format: "iife",
    globalName: "sdk",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.route("**/*", (route) => route.abort());
    await page.addScriptTag({ content: outputFiles[0].text });
    const convert: Editor["convert"] = async (
      source,
      { text, profile, nativeOnly, visual, library }: ConvertOptions = {},
    ) => {
      check(Buffer.byteLength(source) <= maxBytes, "入力は 2 MiB までです");
      check(profile === undefined || ["compact", "import"].includes(profile), "未対応の profile");
      let scene: Scene | undefined;
      let parsed: Drawing | undefined;
      let change: Rename | undefined;
      let preview: string | undefined;
      const warnings = [];
      if (
        !nativeOnly &&
        !source.trimStart().startsWith("{") &&
        /\sdata-(?:right-of|left-of|below|above|gap|fixed)\s*=/.test(source)
      ) {
        const solved = await page.evaluate((options) => sdk.resolveLayout(options), {
          source,
          compact: profile === "compact",
        });
        source = solved.source;
        warnings.push(...solved.warnings);
      }
      if (profile) {
        parsed = await page.evaluate((options) => sdk.parseProfile(options), { source, profile });
      } else if (source.trimStart().startsWith("{")) {
        const input: unknown = JSON.parse(source);
        checkScene(input);
        scene = input;
      } else {
        const svg = await page.evaluate((s) => sdk.readSvg(s), source);
        if ("payload" in svg) {
          const input = decode(svg.payload);
          checkScene(input);
          scene = input;
          preview = svg.preview;
        } else parsed = svg;
      }
      check(!nativeOnly || scene, "シーン入り SVG または .excalidraw が必要です");
      if (parsed?.icons) {
        parsed = await page.evaluate((data) => sdk.expandIcons(data), {
          drawing: parsed,
          assets: iconAssets(parsed.icons, library),
        });
      }
      const files = scene?.files ?? parsed?.files ?? {};
      const native = parsed?.instances?.flatMap((p) => p.elements) ?? [];
      if (parsed) {
        if (native.length) checkItems(native, true);
        checkItems([...parsed.items, ...native]);
        checkFiles(files, parsed.items);
      }
      if (text !== undefined) {
        const split = text.indexOf("=");
        check(
          split > 0 && validText(text.slice(split + 1)) && !text.includes("\n"),
          "--text ID=TEXT で単一行を指定してください",
        );
        change = { id: text.slice(0, split), text: text.slice(split + 1) };
      }
      warnings.push(...(parsed?.warnings ?? []));
      const { svg, json, before, adjustments, report } = await page.evaluate(
        (data) => sdk.render(data),
        {
          scene,
          visual,
          items: parsed?.items,
          instances: parsed?.instances,
          files,
          change,
        },
      );
      warnings.push(...adjustments);
      check(
        Buffer.byteLength(svg) <= maxBytes && Buffer.byteLength(json) <= maxBytes,
        "出力が 2 MiB を超えます",
      );
      const exported: unknown = JSON.parse(json);
      checkScene(exported);
      const saved = await page.evaluate((s) => sdk.readSvg(s), svg);
      check("payload" in saved, "編集用データがありません");
      const embedded = decode(saved.payload);
      checkScene(embedded);
      check(
        isDeepStrictEqual(embedded.elements, exported.elements),
        "保存形式間でシーンが異なります",
      );
      check(
        isDeepStrictEqual(files, exported.files ?? {}) &&
          isDeepStrictEqual(files, embedded.files ?? {}),
        "画像が変化しました",
      );
      if (
        preview &&
        preview !==
          (before
            ? await page.evaluate((s) => {
                const svg = sdk.readSvg(s);
                return "preview" in svg ? svg.preview : undefined;
              }, before)
            : saved.preview)
      ) {
        warnings.push(
          "preview: 表示がシーンの再描画と異なります。表示だけの変更、余白や書式は失われます。埋め込みシーンを優先します",
        );
      }
      if (scene || native.length) {
        for (const original of scene?.elements ?? native) {
          if (
            change &&
            (change.id === original.id || change.id === original.containerId) &&
            original.type === "text"
          )
            continue;
          const updated = exported.elements.find((e) => e.id === original.id);
          const changed = Object.keys(original).filter(
            // 新しいインスタンスには SDK が描画順と編集履歴を割り当てる。
            (key) => {
              if (!scene) {
                if (["index", "version", "versionNonce", "updated"].includes(key)) return false;
                if (
                  updated &&
                  (key === "width" || key === "height") &&
                  Math.abs(original[key] - updated[key]) < 1e-6
                )
                  return false;
              }
              return !isDeepStrictEqual(original[key], updated?.[key]);
            },
          );
          if (changed.length)
            warnings.push(original.id + ": SDK が次の属性を正規化しました " + changed.join(", "));
        }
      }
      if (parsed?.items) {
        const expected =
          native.length + parsed.items.length + parsed.items.filter((e) => e.label).length;
        check(exported.elements.length === expected, "変換で要素数が変化しました");
        for (const item of parsed.items) {
          const e = exported.elements.find((v) => v.id === item.id);
          check(
            e &&
              e.type === item.type &&
              e.fileId === item.fileId &&
              e.startBinding?.elementId === item.start?.id &&
              e.endBinding?.elementId === item.end?.id,
            item.id + ": 図形または接続が失われました",
          );
          check(
            isDeepStrictEqual(item.groupIds ?? [], e.groupIds) &&
              isDeepStrictEqual(item.customData, e.customData) &&
              isDeepStrictEqual(item.pressures, e.pressures) &&
              item.simulatePressure === e.simulatePressure &&
              JSON.stringify(item.points) === JSON.stringify(e.points),
            item.id + ": グループ、元の曲線、筆圧または頂点が変化しました",
          );
          if (item.label && (item.width !== e.width || item.height !== e.height)) {
            warnings.push(item.id + ": ラベルを収めるため箱の寸法が変わりました");
          }
        }
      }
      const elements = exported.elements;
      const images = elements.filter((e) => e.type === "image").map((e) => e.id);
      const arrows = elements.filter((e) => e.type === "arrow");
      const candidates: Item[] = parsed ? [...parsed.items, ...native] : scene!.elements;
      const labels = candidates.filter((e) => e.type === "text" || e.label);
      const retained = labels.filter((item) => {
        const e = elements.find((e) => (item.label ? e.containerId === item.id : e.id === item.id));
        const edited = change && (change.id === e?.id || change.id === e?.containerId);
        const original = item.label ?? item;
        return (
          (e?.originalText ?? e?.text) ===
          (edited && change ? change.text : (original.originalText ?? original.text))
        );
      }).length;
      check(retained === labels.length, "変換で文字列が変化しました");
      const quality = {
        text: { retained, total: labels.length },
        connections: {
          retained: arrows.filter((e) => e.startBinding && e.endBinding).length,
          total: arrows.length,
        },
        editable: elements.length - images.length,
        total: elements.length,
        images,
      };
      for (const finding of report?.findings ?? []) {
        warnings.push(`${finding.selector ?? "visual"}: ${finding.kind} ${finding.message}`);
      }
      const fidelity = parsed?.rasterized
        ? "rasterized"
        : warnings.length
          ? "approximate"
          : "exact";
      return {
        svg,
        json,
        elements,
        warnings,
        quality,
        fidelity,
        ...(report && { visual: report }),
      };
    };
    const patch: Editor["patch"] = async (
      source,
      ops,
      { layout = false, profile, library }: PatchOptions = {},
    ) => {
      validateOps(ops);
      check(Buffer.byteLength(source) <= maxBytes, "入力は 2 MiB までです");
      check(
        profile === undefined || profile === "compact",
        "patch / layout は通常 SVG、compact、シーンが対象です",
      );
      const raw = source.replace(/^\uFEFF/, "");
      const jsonInput = raw.trimStart().startsWith("{");
      if (!jsonInput && !raw.includes("payload-start")) {
        const result = await page.evaluate((options) => sdk.patchSvg(options), {
          source,
          ops,
          layout,
          compact: profile === "compact",
        });
        check(Buffer.byteLength(result.svg) <= maxBytes, "出力が 2 MiB を超えます");
        if (profile || library !== undefined) {
          const validation = await convert(result.svg, { profile, library });
          if (library !== undefined) result.warnings.push(...validation.warnings);
        }
        return result;
      }
      check(!layout && !profile, "シーンの相対配置は patch の place を使ってください");
      const base = await convert(raw, { nativeOnly: true });
      if (!ops.length) return { ...base, [jsonInput ? "json" : "svg"]: source };
      const { scene, warnings } = await page.evaluate((options) => sdk.patchScene(options, sdk), {
        scene: JSON.parse(base.json),
        ops,
      });
      const result = await convert(JSON.stringify(scene));
      result.warnings.unshift(...base.warnings, ...warnings);
      if (result.warnings.length) result.fidelity = "approximate";
      return result;
    };
    const lint: Editor["lint"] = async (source, options) => {
      const { quality, warnings, fidelity, visual } = await convert(source, options);
      return { quality, warnings, fidelity, ...(visual && { visual }) };
    };
    const sync: Editor["sync"] = async (source, edited, { profile, library }: SyncOptions = {}) => {
      check(
        !source.includes("payload-start") && source.trimStart().startsWith("<"),
        "原本の通常 SVG を指定してください",
      );
      const base = await convert(source.replace(/^\uFEFF/, ""), { profile, library });
      const next = await convert(edited, { nativeOnly: true });
      const ops: Operation[] = [];
      const moved = new Set<string>();
      for (const old of base.elements) {
        const cur = next.elements.find((e) => e.id === old.id);
        check(cur, old.id + ": 原本から削除されているため同期できません");
        if (old.type === "rectangle" && (old.x !== cur.x || old.y !== cur.y)) {
          ops.push(["move", old.id, cur.x - old.x, cur.y - old.y]);
          moved.add(old.id);
        }
        if (old.type === "text" && cur.originalText !== old.originalText) {
          check(cur.originalText, old.id + ": 文字列がありません");
          ops.push(["text", old.containerId ?? old.id, cur.originalText]);
        }
      }
      const result = await patch(source, ops, { profile, library });
      check("boxes" in result, "原本の通常 SVG を指定してください");
      result.warnings.push(...next.warnings);
      // 原本への反映結果をもう一度変換する。再現できない変更を黙って落とさない。
      const actual = ops.length
        ? await convert(result.svg.replace(/^\uFEFF/, ""), { profile, library })
        : base;
      const rerouted = new Set<string>();
      for (const { id, field, before, after } of diffScenes(
        JSON.parse(actual.json),
        JSON.parse(next.json),
      )) {
        const e = actual.elements.find((el) => el.id === id);
        if (
          typeof before === "number" &&
          typeof after === "number" &&
          Math.abs(before - after) < 1e-6
        )
          continue;
        if (
          e?.type === "arrow" &&
          ((e.startBinding && moved.has(e.startBinding.elementId)) ||
            (e.endBinding && moved.has(e.endBinding.elementId)))
        ) {
          if (
            ["x", "y", "width", "height", "points"].includes(field) ||
            (["startBinding", "endBinding"].includes(field) &&
              bindingId(before) === bindingId(after))
          ) {
            rerouted.add(id);
            continue;
          }
        }
        throw new Error(id + "." + field + ": 原本に反映できない変更です");
      }
      for (const id of rerouted)
        result.warnings.push(id + ": 移動に伴い矢印の経路または接続位置を再計算しました");
      return { ...result, ops };
    };
    return { convert, patch, lint, sync, close: () => browser.close() };
  } catch (err) {
    await browser.close();
    throw err;
  }
}
