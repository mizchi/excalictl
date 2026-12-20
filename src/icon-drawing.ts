import type { Drawing, IconAsset, IconPlacement, Item } from "./types.ts";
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

export async function expandIcons({
  drawing,
  assets,
}: {
  drawing: Drawing;
  assets: IconAsset[];
}): Promise<Drawing> {
  const { items, files, warnings, icons = [] } = drawing;
  const used = new Set(items.flatMap((e) => (e.label ? [e.id, e.id + ".label"] : [e.id])));
  let offset = 0;
  for (const [i, ref] of icons.entries()) {
    check(!used.has(ref.id), ref.id + ": アイコン ID が図形と重複しています");
    const asset = assets[i];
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
