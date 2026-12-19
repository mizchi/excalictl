import type { SceneSdk, Scene, Rename, Item, Element } from "./types.ts";
import { createElements, requireValue as check } from "./drawing.ts";
import { rename } from "./patch-scene.ts";

export { parseProfile } from "./profiles.ts";
export { patchScene } from "./patch-scene.ts";
export { patchSvg, resolveLayout } from "./patch-svg.ts";
export { readSvg } from "./svg.ts";

declare const sdk: SceneSdk;

// Chromium で実行する。入力は検査済みのシーンか図形の配列だけ。
export async function render({
  scene,
  items,
  files,
  change,
}: {
  scene?: Scene;
  items?: Item[];
  files: Scene["files"];
  change?: Rename;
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
  let elements = scene?.elements ?? createElements(items!, sdk);
  const adjustments = [];
  if (!scene) {
    const groupedLabels = new Map<string, Element>();
    // SDK がラベルに割り当てた乱数 ID を初回のみ安定化する。既存シーンの ID は保存する。
    for (const e of elements) {
      for (const ref of [e.startBinding, e.endBinding]) {
        if (
          ref &&
          Math.abs(ref.focus) > 1 &&
          elements.find((b) => b.id === ref.elementId)?.type === "diamond"
        ) {
          ref.focus = Math.sign(ref.focus);
          adjustments.push(e.id + ": ひし形上の接続位置を編集可能な範囲に補正します");
        }
      }
      if (e.type !== "text" || !e.containerId) continue;
      const box = elements.find((b) => b.id === e.containerId);
      const binding = box?.boundElements?.find((b) => b.id === e.id);
      check(box && binding, e.id + ": ラベルの接続がありません");
      e.id = binding.id = box.id + ".label";
      if (box.groupIds.length) {
        e.groupIds = box.groupIds;
        groupedLabels.set(box.id, e);
      }
    }
    // SDK はラベルを末尾に追加する。グループが分断されないよう箱の直後に戻し、
    // SDK が割り当てた描画順の index は同じ位置で使う。
    if (groupedLabels.size) {
      const ordered = elements.flatMap((e) => {
        if (e.containerId && groupedLabels.has(e.containerId)) return [];
        const label = groupedLabels.get(e.id);
        return label ? [e, label] : [e];
      });
      elements = ordered.map((e, i) => ({ ...e, index: elements[i].index }));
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
  if (change) rename(elements, change, sdk);
  const svg = await output();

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
  return { svg, json, before, adjustments };
}
