export function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
export const number = (s) => {
  requireValue(
    typeof s === "string" &&
      /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s) &&
      Math.abs(+s) <= 50000,
    "不正な座標 " + s,
  );
  return +s;
};
export const attr = (el, key) => number(el.getAttribute(key));
export function translation(el) {
  const match = /^translate\(([^()]+)\)$/.exec(el.getAttribute("transform"));
  requireValue(match, "translate(x y) が必要です");
  const xy = match[1]
    .trim()
    .split(/[\s,]+/)
    .map(number);
  requireValue(xy.length === 2, "座標は 2 個必要です");
  return xy;
}

export function parseXml(source) {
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
        ![...el.childNodes].some((n) => [3, 4].includes(n.nodeType) && n.textContent.trim()),
        "未処理の文字列があります",
      );
    }
  }
  return root;
}

export const ink = "#1e1e1e";
export const label = (text, fontSize = 20) => ({ text, fontSize, fontFamily: 2, strokeColor: ink });
export const box = (id, x, y, width, height) => ({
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
export function line(id, points, start, end) {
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
    ...(start && { start: { id: start }, end: { id: end } }),
  };
}
