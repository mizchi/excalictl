import type { Point, Label, Item, Box, SceneSdk, IconPlacement } from "./types.ts";
export function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export const number = (s: unknown) => {
  requireValue(
    typeof s === "string" &&
      /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s) &&
      Math.abs(+s) <= 50000,
    "不正な座標 " + s,
  );
  return +s;
};
export const attr = (el: Element, key: string) => number(el.getAttribute(key));
export function translation(el: Element): Point {
  const match = /^translate\(([^()]+)\)$/.exec(el.getAttribute("transform") ?? "");
  requireValue(match, "translate(x y) が必要です");
  const xy = match[1]
    .trim()
    .split(/[\s,]+/)
    .map(number);
  requireValue(xy.length === 2, "座標は 2 個必要です");
  return [xy[0], xy[1]];
}

export function parseXml(source: string) {
  requireValue(
    !/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)|payload-start/i.test(source),
    "未対応の XML または埋め込みデータ",
  );
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = doc.documentElement;
  const all = [...doc.querySelectorAll("*")];
  requireValue(
    root.localName === "svg" && !doc.querySelector("parsererror") && all.length <= 2000,
    "SVG XML が不正または要素数超過です",
  );
  for (const el of all) {
    requireValue(
      el.namespaceURI === "http://www.w3.org/2000/svg" && !el.prefix,
      "未対応の名前空間",
    );
    if (!["text", "tspan", "style", "title", "desc"].includes(el.localName)) {
      requireValue(
        ![...el.childNodes].some((n) => [3, 4].includes(n.nodeType) && n.textContent?.trim()),
        "未処理の文字列があります",
      );
    }
  }
  return root;
}

export const ink = "#1e1e1e";
export function checkIcon(name: string, size: number, stroke?: string) {
  requireValue(
    typeof name === "string" &&
      (/^(lucide|logos):[a-z0-9][a-z0-9-]{0,100}$/.test(name) ||
        (/^lib:[\u0020-\ufffd]{1,2048}$/.test(name) &&
          name.slice(4).trim() &&
          name.isWellFormed())),
    "アイコン名は lucide:名前、logos:名前 または lib:ID・名前",
  );
  requireValue(
    Number.isFinite(size) && size >= 8 && size <= 512,
    "アイコンのサイズは 8〜512 px です",
  );
  requireValue(
    stroke === undefined ||
      (name.startsWith("lucide:") && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(stroke)),
    "stroke は Lucide の単色指定のみです",
  );
}

export function readIcon(el: Element, index: number, dx = 0, dy = 0): IconPlacement {
  requireValue(
    el.localName === "use" && !el.childNodes.length && /^[\w.-]{1,100}$/.test(el.id),
    "アイコンには空の use と一意の ID が必要です",
  );
  for (const a of el.attributes)
    requireValue(
      ["id", "data-icon", "data-size", "x", "y", "stroke"].includes(a.name),
      el.id + ": 未対応のアイコン属性 " + a.name,
    );
  const name = el.getAttribute("data-icon")!;
  const size = number(el.getAttribute("data-size") ?? "48");
  const stroke = el.getAttribute("stroke") ?? undefined;
  checkIcon(name, size, stroke);
  const groups: string[] = [];
  for (let g = el.parentElement; g; g = g.parentElement)
    if (g.hasAttribute("data-group")) groups.push(g.id);
  return {
    id: el.id,
    name,
    size,
    stroke,
    index,
    groups,
    x: dx + attr(el, "x"),
    y: dy + attr(el, "y"),
  };
}
export const label = (text: string, fontSize = 20): Label => ({
  text,
  fontSize,
  fontFamily: 2,
  strokeColor: ink,
});
export const box = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
): Item & Box => ({
  id,
  type: "rectangle",
  x,
  y,
  width,
  height,
  fillStyle: "solid",
  strokeColor: ink,
  backgroundColor: "#f1f3f5",
  roughness: 0,
  strokeWidth: 2,
});
export function line(id: string, points: Point[], start?: string | null, end?: string): Item {
  const [x, y] = points[0];
  return {
    id,
    type: "arrow",
    x,
    y,
    points: points.map(([u, v]) => [u - x, v - y]),
    strokeColor: ink,
    roughness: 0,
    strokeWidth: 2,
    ...(start && end && { start: { id: start }, end: { id: end } }),
  };
}

// SDK は接続計算の後に両端を 0.5 ずつずらす。繰り返し変換で縮まないよう
// 接続情報だけを採用し、ルートは入力した頂点をそのまま使う。
export function createElements(items: Item[], sdk: SceneSdk) {
  const arrows = new Map(items.filter((e) => e.type === "arrow").map((e) => [e.id, e]));
  const elements = sdk.convertToExcalidrawElements(
    items.map((item) => (item.type === "freedraw" ? sdk.restoreElements([item], null)[0] : item)),
    { regenerateIds: false },
  );
  for (const element of elements) {
    if (element.type !== "arrow") continue;
    const route = arrows.get(element.id);
    requireValue(route?.points, element.id + ": 接続の頂点がありません");
    element.points = route.points;
  }
  return elements;
}
