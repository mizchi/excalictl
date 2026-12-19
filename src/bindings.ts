import { requireValue as check } from "./drawing.ts";
import type { Element } from "./types.ts";

// SDK が新規に生成した要素だけを直接更新する。保存済みのシーンには適用しない。
export function normalizeBindings(elements: Element[]) {
  const adjustments: string[] = [];
  const groupedLabels = new Map<string, Element>();
  const byId = new Map(elements.map((e) => [e.id, e]));
  for (const e of elements) {
    for (const ref of [e.startBinding, e.endBinding]) {
      if (ref && Math.abs(ref.focus) > 1 && byId.get(ref.elementId)?.type === "diamond") {
        ref.focus = Math.sign(ref.focus);
        adjustments.push(e.id + ": ひし形上の接続位置を編集可能な範囲に補正します");
      }
    }
    if (!e.containerId) continue;
    const box = byId.get(e.containerId);
    const binding = box?.boundElements?.find((b) => b.id === e.id);
    check(box && binding, e.id + ": ラベルの接続がありません");
    e.id = binding.id = box.id + ".label";
    if (box.groupIds.length) {
      e.groupIds = box.groupIds;
      groupedLabels.set(box.id, e);
    }
  }
  if (!groupedLabels.size) return { elements, adjustments };

  // SDK はラベルを末尾に追加する。グループが分断されないよう箱の直後に戻し、
  // SDK が割り当てた描画順の index は同じ位置で使う。
  const ordered = elements.flatMap((e) => {
    if (e.containerId && groupedLabels.has(e.containerId)) return [];
    const label = groupedLabels.get(e.id);
    return label ? [e, label] : [e];
  });
  return { elements: ordered.map((e, i) => ({ ...e, index: elements[i].index })), adjustments };
}
