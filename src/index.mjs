import { isDeepStrictEqual } from "node:util";
import { createRequire } from "node:module";
import {
  check,
  checkFiles,
  checkItems,
  checkScene,
  decode,
  maxBytes,
  validText,
} from "./scene.mjs";
import { readSvg } from "./svg.mjs";
import { diffScenes, mergeScenes } from "./merge.mjs";
export { diffScenes, mergeScenes };
export { graphSource } from "./graph.mjs";
import { validateOps } from "./layout.mjs";

// Chromium で実行する。入力は検査済みのシーンか図形の配列だけ。
async function render({ scene, items, files, change }) {
  for (const file of Object.values(files)) {
    const image = new Image();
    image.src = file.dataURL;
    try {
      await image.decode();
    } catch {
      throw new Error(file.id + ": PNG を展開できません");
    }
  }
  const appState = { viewBackgroundColor: "#ffffff", ...scene?.appState };
  const elements =
    scene?.elements ?? sdk.convertToExcalidrawElements(items, { regenerateIds: false });
  const adjustments = [];
  if (!scene) {
    // SDK がラベルに割り当てた乱数 ID を初回のみ安定化する。既存シーンの ID は保存する。
    for (const e of elements) {
      for (const ref of [e.startBinding, e.endBinding]) {
        if (
          Math.abs(ref?.focus) > 1 &&
          elements.find((b) => b.id === ref.elementId)?.type === "diamond"
        ) {
          ref.focus = Math.sign(ref.focus);
          adjustments.push(e.id + ": ひし形上の接続位置を編集可能な範囲に補正します");
        }
      }
      if (e.type !== "text" || !e.containerId) continue;
      const box = elements.find((b) => b.id === e.containerId);
      const binding = box.boundElements.find((b) => b.id === e.id);
      e.id = binding.id = box.id + ".label";
    }
  }
  const output = async () =>
    (
      await sdk.exportToSvg({
        elements,
        files,
        exportPadding: elements.length === 1 && elements[0].type === "image" ? 0 : 16,
        skipInliningFonts: true,
        appState: { ...appState, exportBackground: true, exportEmbedScene: true },
      })
    ).outerHTML;
  const before = scene && change ? await output() : null;
  if (change) sdk.rename(elements, change, sdk);
  const svg = await output();

  // 生成した SVG をエディタと同じ経路で読み戻し、編集対象と接続を照合する。
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const loaded = await sdk.loadFromBlob(blob, null, null);
  const restored = loaded.elements;
  const json = sdk.serializeAsJSON(restored, appState, loaded.files ?? {}, "local");
  const signature = (a) =>
    a.map((e) => [
      e.id,
      e.type,
      e.text,
      e.containerId,
      e.fileId,
      e.startBinding?.elementId,
      e.endBinding?.elementId,
    ]);
  if (JSON.stringify(signature(elements)) !== JSON.stringify(signature(restored))) {
    throw new Error("SDK 再読み込みで要素、文字または接続が変化しました");
  }
  return { svg, json, before, adjustments };
}

export async function openEditor() {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const { build } = createRequire(import.meta.url)("esbuild");
  const { outputFiles } = await build({
    stdin: {
      contents: `export {convertToExcalidrawElements, exportToSvg, loadFromBlob, newElementWith, serializeAsJSON} from "@excalidraw/excalidraw";
      export {parseProfile} from "./profiles.mjs";
      export {patchScene,rename} from "./patch-scene.mjs";
      export {patchSvg,resolveLayout} from "./patch-svg.mjs";`,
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
    const convert = async (source, { text, profile, nativeOnly } = {}) => {
      check(Buffer.byteLength(source) <= maxBytes, "入力は 2 MiB までです");
      check(profile === undefined || ["compact", "import"].includes(profile), "未対応の profile");
      let scene, parsed, change;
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
      if (profile)
        parsed = await page.evaluate((options) => sdk.parseProfile(options), { source, profile });
      else if (source.trimStart().startsWith("{")) scene = JSON.parse(source);
      else {
        parsed = await page.evaluate(readSvg, source);
        if (parsed.payload) scene = decode(parsed.payload);
      }
      check(!nativeOnly || scene, "シーン入り SVG または .excalidraw が必要です");
      const files = scene?.files ?? parsed?.files ?? {};
      if (scene) checkScene(scene);
      else {
        checkItems(parsed.items);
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
      const { svg, json, before, adjustments } = await page.evaluate(render, {
        scene,
        items: parsed?.items,
        files,
        change,
      });
      warnings.push(...adjustments);
      check(
        Buffer.byteLength(svg) <= maxBytes && Buffer.byteLength(json) <= maxBytes,
        "出力が 2 MiB を超えます",
      );
      const exported = JSON.parse(json);
      checkScene(exported);
      const saved = await page.evaluate(readSvg, svg);
      const embedded = decode(saved.payload);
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
        parsed?.preview &&
        parsed.preview !== (before ? (await page.evaluate(readSvg, before)).preview : saved.preview)
      ) {
        warnings.push(
          "preview: 表示がシーンの再描画と異なります。表示だけの変更、余白や書式は失われます。埋め込みシーンを優先します",
        );
      }
      if (scene) {
        for (const original of scene.elements) {
          if (
            change &&
            (change.id === original.id || change.id === original.containerId) &&
            original.type === "text"
          )
            continue;
          const updated = exported.elements.find((e) => e.id === original.id);
          const changed = Object.keys(original).filter(
            (key) => !isDeepStrictEqual(original[key], updated?.[key]),
          );
          if (changed.length)
            warnings.push(original.id + ": SDK が次の属性を正規化しました " + changed.join(", "));
        }
      }
      if (parsed?.items) {
        const expected = parsed.items.length + parsed.items.filter((e) => e.label).length;
        check(exported.elements.length === expected, "変換で要素数が変化しました");
        for (const item of parsed.items) {
          const e = exported.elements.find((v) => v.id === item.id);
          check(
            e?.type === item.type &&
              e.fileId === item.fileId &&
              e.startBinding?.elementId === item.start?.id &&
              e.endBinding?.elementId === item.end?.id,
            item.id + ": 図形または接続が失われました",
          );
          if (item.label && (item.width !== e.width || item.height !== e.height)) {
            warnings.push(item.id + ": ラベルを収めるため箱の寸法が変わりました");
          }
        }
      }
      const elements = exported.elements;
      const images = elements.filter((e) => e.type === "image").map((e) => e.id);
      const arrows = elements.filter((e) => e.type === "arrow");
      const labels = (parsed?.items ?? scene.elements).filter((e) => e.type === "text" || e.label);
      const retained = labels.filter((item) => {
        const e = elements.find((e) => (item.label ? e.containerId === item.id : e.id === item.id));
        const edited = change && (change.id === e?.id || change.id === e?.containerId);
        const original = item.label ?? item;
        return (
          (e?.originalText ?? e?.text) ===
          (edited ? change.text : (original.originalText ?? original.text))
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
      return { svg, json, elements, warnings, quality };
    };
    const patch = async (source, ops, { layout = false, profile } = {}) => {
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
        if (profile) await convert(result.svg, { profile });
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
      return result;
    };
    const lint = async (source, options) => {
      const { quality, warnings } = await convert(source, options);
      return { quality, warnings };
    };
    const sync = async (source, edited, { profile } = {}) => {
      check(
        !source.includes("payload-start") && source.trimStart().startsWith("<"),
        "原本の通常 SVG を指定してください",
      );
      const base = await convert(source.replace(/^\uFEFF/, ""), { profile });
      const next = await convert(edited, { nativeOnly: true });
      const ops = [];
      const moved = new Set();
      for (const old of base.elements) {
        const cur = next.elements.find((e) => e.id === old.id);
        check(cur, old.id + ": 原本から削除されているため同期できません");
        if (old.type === "rectangle" && (old.x !== cur.x || old.y !== cur.y)) {
          ops.push(["move", old.id, cur.x - old.x, cur.y - old.y]);
          moved.add(old.id);
        }
        if (old.type === "text" && cur.originalText !== old.originalText) {
          ops.push(["text", old.containerId ?? old.id, cur.originalText]);
        }
      }
      const result = await patch(source, ops, { profile });
      result.warnings.push(...next.warnings);
      // 原本への反映結果をもう一度変換する。再現できない変更を黙って落とさない。
      const actual = ops.length
        ? await convert(result.svg.replace(/^\uFEFF/, ""), { profile })
        : base;
      const rerouted = new Set();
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
          (moved.has(e.startBinding?.elementId) || moved.has(e.endBinding?.elementId))
        ) {
          if (
            ["x", "y", "width", "height", "points"].includes(field) ||
            (["startBinding", "endBinding"].includes(field) &&
              before?.elementId === after?.elementId)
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
