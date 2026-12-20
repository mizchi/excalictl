import type { SceneSdk, Scene, Rename, Item, Element, Drawing } from "./types.ts";
import { createElements, requireValue as check } from "./drawing.ts";
import { normalizeBindings } from "./bindings.ts";
import { rename } from "./patch-scene.ts";
import { inspectVisual } from "./visual.ts";

export { parseProfile } from "./profiles.ts";
export { expandIcons } from "./icon-drawing.ts";
export { patchScene } from "./patch-scene.ts";
export { patchSvg, resolveLayout } from "./patch-svg.ts";
export { readSvg } from "./svg.ts";

declare const sdk: SceneSdk;

// Chromium で実行する。入力は検査済みのシーンか図形の配列だけ。
export async function render({
  scene,
  items,
  instances,
  files,
  change,
  visual,
}: {
  scene?: Scene;
  items?: Item[];
  instances?: Drawing["instances"];
  files: Scene["files"];
  change?: Rename;
  visual?: boolean;
}) {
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
  check(scene || items, "シーンまたは図形が必要です");
  const { elements, adjustments } = scene
    ? { elements: scene.elements, adjustments: [] }
    : normalizeBindings(createElements(items!, sdk));
  // 素材は既に接続済みのシーン。SDK にラベルや接続を再生成させず原稿順に挿入する。
  for (const instance of instances ?? []) {
    const next = items![instance.index];
    const at = next ? elements.findIndex((e) => e.id === next.id) : elements.length;
    check(at >= 0, "ライブラリの挿入位置がありません");
    elements.splice(at, 0, ...instance.elements);
  }
  const padding = elements.length === 1 && elements[0].type === "image" ? 0 : 16;
  const output = () =>
    sdk.exportToSvg({
      elements,
      files,
      exportPadding: padding,
      skipInliningFonts: true,
      appState: { ...appState, exportBackground: true, exportEmbedScene: true },
    });
  const before = scene && change ? (await output()).outerHTML : null;
  if (change) rename(elements, change, sdk);
  const root = await output();
  const svg = root.outerHTML;

  // 生成した SVG をエディタと同じ経路で読み戻し、編集対象と接続を照合する。
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const loaded = await sdk.loadFromBlob(blob, null, null);
  const restored = loaded.elements;
  const json = sdk.serializeAsJSON(restored, appState, loaded.files ?? {}, "local");
  const signature = (a: Element[]) =>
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
  const report = visual
    ? await inspectVisual(root, elements, sdk.getCommonBounds(elements), padding)
    : undefined;
  return { svg, json, before, adjustments, report };
}
