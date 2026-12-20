import type {
  Drawing,
  Element,
  IconAsset,
  IconPlacement,
  Item,
  LibraryAsset,
  SceneSdk,
} from "./types.ts";
import { requireValue as check, ink, parseXml } from "./drawing.ts";
import { subpaths } from "./path.ts";
import { readSvg } from "./svg.ts";

const ns = "http://www.w3.org/2000/svg";

// Lucide 固有の表現を通常 SVG の対応範囲に収める。外部入力の許可属性は増やさない。
function lineArt(body: string) {
  const root = parseXml(`<svg xmlns="${ns}">${body}</svg>`);
  for (const path of root.querySelectorAll("path")) {
    // Z 後の現在位置は始点。次の命令が続くときはそこで新しい線を始める。
    const d = path.getAttribute("d")!.replace(/z(?=[lhvcsqta])/gi, "z m0 0 ");
    path.setAttribute("d", d);
    if (path.getAttribute("fill-rule") !== "evenodd") continue;
    // 線なしの閉じた輪郭は、同じ線を往復して結ぶと evenodd の穴が残る。
    const loops = subpaths(d, "icon").map((p) => p.points);
    check(
      !path.closest("[stroke]") &&
        loops.every((p) => p.at(-1)![0] === p[0][0] && p.at(-1)![1] === p[0][1]),
      "未対応のアイコン輪郭",
    );
    const poly = root.ownerDocument.createElementNS(ns, "polygon");
    poly.setAttribute("fill", path.getAttribute("fill")!);
    poly.setAttribute("points", loops.flatMap((p) => [...p, loops[0][0]]).join(" "));
    path.replaceWith(poly);
  }
  return root.outerHTML;
}

// Lucide の線画を通常の SVG と同じパーサーに通す。拡大後の点列を正とし、
// 変換前の座標系で記述された曲線データを復元に使わない。
function vector(ref: IconPlacement, asset: IconAsset, scale: number): Item[] {
  const body = asset.body.replaceAll("currentColor", ref.stroke ?? ink);
  const parsed = readSvg(lineArt(body));
  check("items" in parsed && parsed.items.length, ref.name + ": 線画を展開できません");
  return parsed.items.map((item, i) => {
    const { type } = item;
    check(
      type === "line" || type === "ellipse" || type === "rectangle",
      ref.name + ": 未対応のアイコン要素",
    );
    const part: Item = {
      id: ref.id + "." + (i + 1),
      type,
      groupIds: [ref.id, ...ref.groups],
      x: ref.x + item.x * scale,
      y: ref.y + item.y * scale,
      strokeColor: item.strokeColor,
      strokeWidth: (item.strokeWidth ?? 2) * scale,
      backgroundColor: item.backgroundColor,
      fillStyle: "solid",
      roughness: 0,
    };
    // ゼロ長の丸い線端は点として描く。
    if (item.points?.every(([x, y]) => x === 0 && y === 0)) {
      const r = part.strokeWidth! / 2;
      return {
        ...part,
        type: "ellipse",
        x: part.x - r,
        y: part.y - r,
        width: r * 2,
        height: r * 2,
        strokeColor: "transparent",
        backgroundColor: item.strokeColor,
      };
    }
    if (item.points) part.points = item.points.map(([x, y]) => [x * scale, y * scale]);
    else {
      part.width = item.width! * scale;
      part.height = item.height! * scale;
      if (item.roundness) part.roundness = item.roundness;
    }
    return part;
  });
}

// この画像の内容は同梱の logos セットのみ。図の原稿や外部 URL は渡さない。
async function logo(
  ref: IconPlacement,
  asset: IconAsset,
  scale: number,
  files: Drawing["files"],
): Promise<Item> {
  const { id, name, x, y } = ref;
  const width = asset.width * scale,
    height = asset.height * scale;
  const fileId = "logo-" + name.slice(6);
  if (!Object.hasOwn(files, fileId)) {
    const canvas = document.createElement("canvas");
    const ratio = 512 / Math.max(asset.width, asset.height);
    canvas.width = Math.max(1, Math.round(asset.width * ratio));
    canvas.height = Math.max(1, Math.round(asset.height * ratio));
    const ctx = canvas.getContext("2d")!;
    const image = new Image();
    const svg = `<svg xmlns="${ns}" xmlns:xlink="http://www.w3.org/1999/xlink" width="${canvas.width}" height="${canvas.height}" viewBox="${asset.left} ${asset.top} ${asset.width} ${asset.height}">${asset.body}</svg>`;
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    ctx.drawImage(image, 0, 0);
    check(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v),
      name + ": ロゴが空です",
    );
    files[fileId] = { id: fileId, mimeType: "image/png", dataURL: canvas.toDataURL(), created: 1 };
  }
  return {
    id,
    type: "image",
    fileId,
    status: "saved",
    strokeColor: "transparent",
    x: x + (ref.size - width) / 2,
    y: y + (ref.size - height) / 2,
    width,
    height,
    groupIds: ref.groups,
  };
}

declare const sdk: SceneSdk;

function place(ref: IconPlacement, asset: LibraryAsset, warnings: string[]): Element[] {
  const [left, top, right, bottom] = sdk.getCommonBounds(asset.elements);
  const width = right - left,
    height = bottom - top;
  const scale = ref.size / Math.max(width, height);
  check(Number.isFinite(scale) && scale > 0, ref.name + ": 素材の寸法が不正です");
  const prefix = (id: string) => ref.id + "." + id;
  warnings.push(...asset.warnings.map((w) => ref.id + ": " + w));
  return asset.elements.map((original) => {
    const e = structuredClone(original);
    e.id = prefix(e.id);
    e.index = null;
    e.groupIds = [...e.groupIds.map(prefix), ref.id, ...ref.groups];
    e.x = ref.x + (ref.size - width * scale) / 2 + (e.x - left) * scale;
    e.y = ref.y + (ref.size - height * scale) / 2 + (e.y - top) * scale;
    e.width *= scale;
    e.height *= scale;
    e.strokeWidth = (e.strokeWidth ?? 1) * scale;
    if (e.fontSize) e.fontSize *= scale;
    if (e.roundness?.value) e.roundness.value *= scale;
    if (e.points) e.points = e.points.map(([x, y]) => [x * scale, y * scale]);
    if (e.customData && scale !== 1) {
      delete e.customData;
      warnings.push(e.id + ": 拡縮後は頂点を保持し、元の SVG 曲線データは失われます");
    }
    if (e.containerId) e.containerId = prefix(e.containerId);
    for (const b of (e.boundElements ??= [])) b.id = prefix(b.id);
    for (const b of [e.startBinding, e.endBinding]) {
      if (!b) continue;
      b.elementId = prefix(b.elementId);
      b.gap *= scale;
    }
    return e;
  });
}

export async function expandIcons({
  drawing,
  assets,
}: {
  drawing: Drawing;
  assets: (IconAsset | LibraryAsset)[];
}): Promise<Drawing> {
  const { items, files, warnings, icons = [] } = drawing;
  const used = new Set(items.flatMap((e) => (e.label ? [e.id, e.id + ".label"] : [e.id])));
  const groups = new Set([
    ...items.flatMap((e) => e.groupIds ?? []),
    ...icons.flatMap((ref) => ref.groups),
  ]);
  for (const { id } of icons) {
    check(!groups.has(id), id + ": グループ ID が重複しています");
    groups.add(id);
  }
  let offset = 0;
  for (const [i, ref] of icons.entries()) {
    check(!used.has(ref.id), ref.id + ": アイコン ID が図形と重複しています");
    const asset = assets[i];
    if ("elements" in asset) {
      const elements = place(ref, asset, warnings);
      // 原稿の別の配置と同じグループになると、GUI で一緒に動いてしまう。
      for (const id of new Set(asset.elements.flatMap((e) => e.groupIds))) {
        const group = ref.id + "." + id;
        check(!groups.has(group), group + ": 素材内のグループ ID が重複しています");
        groups.add(group);
      }
      (drawing.instances ??= []).push({ index: ref.index + offset, elements });
      continue;
    }
    const scale = ref.size / Math.max(asset.width, asset.height);
    const label = ref.id + ": " + ref.name;
    let parts: Item[];
    if (ref.name.startsWith("lucide:")) {
      parts = vector(ref, asset, scale);
      warnings.push(
        label + " を図形に展開し、曲線、線端、角丸を近似します。名前による参照は原稿に残ります",
      );
    } else {
      parts = [await logo(ref, asset, scale, files)];
      drawing.rasterized = true;
      warnings.push(label + " を PNG に変換します。内部のパスと拡大時の精度は保持できません");
    }
    items.splice(ref.index + offset, 0, ...parts);
    offset += parts.length;
  }
  delete drawing.icons;
  return drawing;
}
