import type { Box, Element, Scene, Point } from "./types.ts";
import { ink } from "./drawing.ts";
import { escapeXml } from "./xml.ts";
import {
  check,
  checkFiles,
  checkKeys,
  checkScene,
  isColor,
  maxBytes,
  validText,
  validId,
} from "./scene.ts";
import { parsePath } from "./path.ts";

type Vertex = readonly [number, number];
interface Paint {
  id: string;
  stroke?: string;
  strokeWidth?: number;
  fill?: string;
}
interface Caption {
  text: string;
  fill?: string;
  fontSize?: number;
}
export type Shape =
  | (Paint & Box & { type: "rectangle"; label?: Caption })
  | (Paint & Box & { type: "ellipse" | "diamond" })
  | (Paint & { type: "polygon" | "line"; points: readonly Vertex[] })
  | (Paint & { type: "arrow"; points: readonly Vertex[]; edge?: readonly [string, string] })
  | (Paint & { type: "path"; d: string; x?: number; y?: number })
  | {
      type: "freedraw";
      id: string;
      stroke?: string;
      strokeWidth?: number;
      points: readonly Vertex[];
      pressures?: readonly number[];
      simulatePressure?: boolean;
    }
  | {
      type: "text";
      id: string;
      x: number;
      y: number;
      text: string;
      fontSize?: number;
      fill?: string;
    }
  | (Box & { type: "image"; dataURL: string })
  | { type: "group"; id: string; children: readonly Shape[] };

const attrs: Record<Shape["type"], string> = {
  rectangle: "x y width height stroke strokeWidth fill label",
  ellipse: "x y width height stroke strokeWidth fill",
  diamond: "x y width height stroke strokeWidth fill",
  image: "x y width height dataURL",
  text: "x y text fontSize fill",
  arrow: "points edge stroke strokeWidth fill",
  polygon: "points stroke strokeWidth fill",
  line: "points stroke strokeWidth fill",
  path: "x y d stroke strokeWidth fill",
  freedraw: "points stroke strokeWidth pressures simulatePressure",
  group: "children",
};
const coordinate = (n: number) => Number.isFinite(n) && Math.abs(n) <= 50000;
const pointsAttr = (points: readonly Vertex[]) => points.map(([x, y]) => x + "," + y).join(" ");
const simpleId = (id: string) => validId(id) && !id.includes("->");

function caption(
  { text, fill = ink, fontSize = 20 }: Caption,
  id: string,
  x: number,
  y: number,
  center = false,
) {
  check(
    validText(text) &&
      !/[\r\n]/.test(text) &&
      Number.isFinite(fontSize) &&
      fontSize >= 1 &&
      fontSize <= 256 &&
      isColor(fill),
    id + ": 文字、色またはフォントサイズ",
  );
  const anchor = center ? ' text-anchor="middle"' : "";
  const baseline = y + (center ? 0.35 : 0.85) * fontSize;
  return `<text id="${id}" x="${x}" y="${baseline}"${anchor} fill="${fill}" font-family="Helvetica, Arial, sans-serif" font-size="${fontSize}">${escapeXml(text)}</text>`;
}

// 座標は SVG のユーザー座標。パスの x, y だけは d への平行移動量。
export function shapesToSvg(shapes: readonly Shape[]): string {
  const ids = new Set<string>();
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  let count = 0,
    vertices = 0,
    padding = 16;
  const include = (x: number, y: number) => {
    check(coordinate(x) && coordinate(y), "座標が範囲外です");
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  };
  let marker = false;
  const targets = new Set<string>(),
    boxes = new Set<string>();
  const emit = (s: Shape, depth: number): string => {
    check(depth <= 31 && ++count <= 500, "図形数または階層が上限を超えます");
    const { id, type } = s;
    check(Object.hasOwn(attrs, type), "未対応の図形");
    checkKeys(s as unknown, "id type " + attrs[type], id);
    const edge = type === "arrow" ? s.edge : undefined;
    if (edge) {
      check(
        Array.isArray(edge) && edge.length === 2 && edge.every(simpleId),
        id + ": 矢印には始点と終点の ID が必要です",
      );
      for (const target of edge) targets.add(target);
    }
    check(
      (type === "arrow" ? validId(id) : simpleId(id)) && !ids.has(id),
      "不正または重複した ID " + id,
    );
    ids.add(id);
    const key =
      'id="' +
      escapeXml(id) +
      '"' +
      (edge ? ' data-edge="' + escapeXml(edge.join("->")) + '"' : "");
    if (s.type === "group") {
      check(Array.isArray(s.children) && s.children.length > 0, id + ": 空のグループです");
      return `<g ${key} data-group="true">${s.children.map((child) => emit(child, depth + 1)).join("")}</g>`;
    }
    if ("width" in s) {
      const { x, y, width: w, height: h } = s;
      check(
        Number.isFinite(w) &&
          w >= 0.1 &&
          w <= 10000 &&
          Number.isFinite(h) &&
          h >= 0.1 &&
          h <= 10000,
        id + ": 幅または高さ",
      );
      include(x, y);
      include(x + w, y + h);
      if (s.type === "image") {
        checkFiles({ [id]: { id, mimeType: "image/png", dataURL: s.dataURL, created: 0 } }, [
          { type: "image", fileId: id },
        ]);
        return `<image ${key} x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none" href="${s.dataURL}"/>`;
      }
      boxes.add(id);
    }
    if (s.type === "text") {
      const text = caption(s, id, s.x, s.y);
      const size = s.fontSize ?? 20;
      include(s.x, s.y);
      include(s.x + s.text.length * size, s.y + size);
      return text;
    }
    const fill = "fill" in s ? s.fill : undefined;
    check(isColor(fill ?? "transparent"), id + ": 塗りの色");
    const stroke = s.stroke ?? ink,
      width = s.strokeWidth ?? 2;
    check(
      isColor(stroke) && Number.isFinite(width) && width >= 0.1 && width <= 64,
      id + ": 線の色または幅",
    );
    padding = Math.max(padding, width);
    const paint = `stroke="${stroke}" stroke-width="${width}" fill="${fill ?? "none"}"`;
    const style = `${key} ${paint}`;
    if (s.type === "path") {
      const dx = s.x ?? 0,
        dy = s.y ?? 0;
      check(coordinate(dx) && coordinate(dy), id + ": 平行移動");
      const pts = parsePath(s.d, id);
      vertices += pts.length;
      for (const [a, b] of pts) include(a + dx, b + dy);
      const move = dx || dy ? ' transform="translate(' + dx + " " + dy + ')"' : "";
      return "<path " + style + move + ' d="' + escapeXml(s.d) + '"/>';
    }
    if ("width" in s) {
      const { x, y, width: w, height: h } = s;
      const cx = x + w / 2,
        cy = y + h / 2;
      if (s.type === "rectangle") {
        const geom = `x="${x}" y="${y}" width="${w}" height="${h}"`;
        if (!s.label) return `<rect ${style} ${geom}/>`;
        checkKeys(s.label, "text fill fontSize", id);
        const labelId = id + ".label";
        check(
          simpleId(labelId) && !ids.has(labelId) && ++count <= 500,
          id + ": ラベル ID の重複または上限超過",
        );
        ids.add(labelId);
        const text = caption(s.label, labelId, cx, cy, true);
        return `<g data-node="${id}"><rect ${paint} ${geom}/>${text}</g>`;
      }
      if (s.type === "ellipse")
        return `<ellipse ${style} cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}"/>`;
      const coords = pointsAttr([
        [cx, y],
        [x + w, cy],
        [cx, y + h],
        [x, cy],
      ]);
      return `<polygon ${style} points="${coords}"/>`;
    }
    check(
      Array.isArray(s.points) &&
        s.points.length >= (s.type === "polygon" ? 3 : 2) &&
        s.points.length <= (s.type === "freedraw" ? 5000 : s.type === "polygon" ? 255 : 256),
      id + ": 頂点数",
    );
    for (const p of s.points) {
      check(Array.isArray(p) && p.length === 2, id + ": 頂点");
      include(p[0], p[1]);
    }
    vertices += s.points.length + (s.type === "polygon" ? 1 : 0);
    let extra = "";
    if (s.type === "arrow") {
      marker = true;
      extra = ' marker-end="url(#excalictl-arrow)"';
    }
    if (s.type === "freedraw") {
      const pressures = s.pressures ?? [];
      const simulate = s.simulatePressure ?? !pressures.length;
      check(
        typeof simulate === "boolean" &&
          Array.isArray(pressures) &&
          ((simulate && !pressures.length) || pressures.length === s.points.length) &&
          pressures.every((p) => Number.isFinite(p) && p >= 0 && p <= 1),
        id + ": 筆圧が不正です",
      );
      extra = ' data-freedraw="' + (simulate ? "simulate" : "pen") + '"';
      if (pressures.length) extra += ' data-pressures="' + pressures.join(" ") + '"';
    }
    const tag = s.type === "polygon" ? "polygon" : "polyline";
    return `<${tag} ${style}${extra} points="${pointsAttr(s.points)}"/>`;
  };
  const body = shapes.map((s) => emit(s, 0)).join("\n");
  check(count && vertices <= 5000, "図形が空または頂点数の上限超過です");
  for (const id of targets) check(boxes.has(id), id + ": 矢印の接続先がありません");
  check(!marker || !ids.has("excalictl-arrow"), "矢印のマーカーと ID が重複しています");
  const defs = marker
    ? '<defs><marker id="excalictl-arrow" markerWidth="7" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0 0L7 3L0 6Z"/></marker></defs>'
    : "";
  const bounds = [
    left - padding,
    top - padding,
    right - left + 2 * padding,
    bottom - top + 2 * padding,
  ];
  check(bounds.every(coordinate), "viewBox が範囲外です");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.join(" ")}">\n${defs}${body}\n</svg>`;
  check(Buffer.byteLength(svg) <= maxBytes, "出力が 2 MiB を超えます");
  return svg;
}

// 元の曲線を復元できるのは頂点が一致する場合だけ。全体の移動は d に触れずに反映。
function restoreCurve(e: Element, d: string) {
  const source = parsePath(d, e.id);
  const [u, v] = source[0];
  // 塗りだけの開いたパスは readSvg が末尾に始点を足している。
  if (e.strokeColor === "transparent" && (source.at(-1)![0] !== u || source.at(-1)![1] !== v))
    source.push(source[0]);
  if (
    e.points!.length !== source.length ||
    !source.every(([x, y], i) => {
      const [a, b] = e.points![i];
      return Math.abs(x - u - a) < 1e-6 && Math.abs(y - v - b) < 1e-6;
    })
  )
    return;
  return { type: "path" as const, d, x: e.x - u, y: e.y - v };
}

export function sceneToShapes(scene: Scene): { shapes: Shape[]; warnings: string[] } {
  checkScene(scene);
  const warnings = ["scene: 通常 SVG には編集履歴とキャンバス設定を含めません"];
  const shapes: Shape[] = [];
  const stack: { id: string; children: Shape[] }[] = [];
  const seen = new Set<string>();
  // data-node のラベル ID は箱の ID から生成される。一致する組だけを再結合する。
  const labels = new Map<string, Caption>();
  const rectangles = new Set(
    scene.elements.filter((e) => e.type === "rectangle" && !e.groupIds.length).map((e) => e.id),
  );
  for (const e of scene.elements) {
    if (
      e.type === "text" &&
      e.containerId &&
      rectangles.has(e.containerId) &&
      e.id === e.containerId + ".label" &&
      !e.groupIds.length &&
      !e.angle &&
      !e.locked &&
      e.opacity === 100 &&
      e.text &&
      !/[\r\n]/.test(e.text)
    ) {
      labels.set(e.containerId, { text: e.text, fontSize: e.fontSize, fill: e.strokeColor });
      warnings.push(e.id + ": ラベルを箱の中央に配置し、フォントを近似します");
    }
  }
  function project(e: Element): Shape {
    const { id, type, x, y, width, height } = e;
    const warn = (message: string) => warnings.push(id + ": " + message);
    check(!e.angle, id + ": 回転した図形は通常 SVG に戻せません");
    if (e.locked) warn("ロックは解除されます");
    if (e.opacity !== 100) warn("不透明度を 100% にします");
    if (type === "image") {
      check(
        Array.isArray(e.scale) && e.scale.every((n) => n === 1),
        id + ": 反転した画像は未対応です",
      );
      return { type, id, x, y, width, height, dataURL: scene.files[e.fileId!].dataURL };
    }
    if (type === "text") {
      check(e.text && !/[\r\n]/.test(e.text), id + ": 複数行の文字は通常 SVG に戻せません");
      warn(
        e.containerId
          ? "箱との接続を外し、文字の位置とフォントを近似します"
          : "文字の位置とフォントを近似します",
      );
      return { type, id, x, y, text: e.text, fontSize: e.fontSize, fill: e.strokeColor };
    }
    const stroke = { id, stroke: e.strokeColor, strokeWidth: e.strokeWidth };
    if (type === "freedraw") {
      warn("通常 SVG の表示は一定幅の折れ線です。筆圧は data 属性に保持します");
      return {
        type,
        ...stroke,
        points: absolutePoints(e),
        pressures: e.pressures,
        simulatePressure: e.simulatePressure,
      };
    }
    if (
      e.roughness ||
      e.roundness ||
      e.strokeStyle !== "solid" ||
      (e.fillStyle !== "solid" && e.backgroundColor !== "transparent")
    )
      warn("手描きの揺れ、角丸、線種、塗り模様を省略します");
    const paint = { ...stroke, fill: e.backgroundColor };
    if (type === "rectangle") return { type, ...paint, x, y, width, height, label: labels.get(id) };
    if (type === "ellipse" || type === "diamond") return { type, ...paint, x, y, width, height };
    const points = absolutePoints(e);
    if (type === "arrow") {
      const from = e.startBinding?.elementId,
        to = e.endBinding?.elementId;
      if (e.startArrowhead || e.endArrowhead !== "arrow") warn("矢尻は終点の標準形に置き換えます");
      if (from && to) {
        warn("矢印の接続位置と矢尻を再計算します");
        return { type, ...paint, points, edge: [from, to] };
      }
      if (from || to) warn("接続先を保持できないため、独立した矢印にします");
      return { type, ...paint, points };
    }
    if (e.customData) {
      const curve = restoreCurve(e, e.customData.excalictl.d);
      if (curve) return { ...paint, ...curve };
      warn("頂点が変わったため、元の曲線を使わず編集後の折れ線を出力します");
    }
    if (e.startArrowhead || e.endArrowhead) warn("線の矢尻を省略します");
    return { type: "line", ...paint, points };
  }
  for (const e of scene.elements) {
    if (e.containerId && labels.has(e.containerId) && e.id === e.containerId + ".label") continue;
    const groups = e.groupIds.toReversed();
    let depth = 0;
    while (depth < groups.length && stack[depth]?.id === groups[depth]) depth++;
    stack.length = depth;
    for (const id of groups.slice(depth)) {
      check(!seen.has(id) && stack.length < 31, id + ": グループの順序または階層を再現できません");
      seen.add(id);
      const children: Shape[] = [];
      (stack.at(-1)?.children ?? shapes).push({ type: "group", id, children });
      stack.push({ id, children });
    }
    (stack.at(-1)?.children ?? shapes).push(project(e));
  }
  return { shapes, warnings };
}

function absolutePoints(e: Element): Point[] {
  return e.points!.map(([a, b]) => [e.x + a, e.y + b]);
}
