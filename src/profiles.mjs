import { routeBoxes } from "./layout.mjs";
// Chromium 内で動く入力アダプター。元の XML は描画も実行もしない。
// @typedef {{items: object[], files: Record<string, object>, warnings: string[]}} Drawing
import { readSvg } from "./svg.mjs";
import { generatedDiagram, icon, chart } from "./generated.mjs";

import { requireValue, number, attr, translation, parseXml, label, box, line } from "./drawing.mjs";

function compact(root) {
  const only = (el, attrs) => {
    for (const a of el.attributes)
      requireValue(attrs.includes(a.name), el.localName + ": 未対応の属性 " + a.name);
  };
  only(root, ["xmlns"]);
  const nodes = new Map(),
    items = [],
    edges = [];
  for (const el of root.children) {
    let node;
    if (el.localName === "path") {
      only(el, ["data-edge", "data-via"]);
      requireValue(!el.childElementCount, "path の子要素は未対応です");
      edges.push(el);
      continue;
    }
    if (el.localName === "g") {
      only(el, ["id", "transform"]);
      const [rect, text] = el.children;
      requireValue(
        el.childElementCount === 2 &&
          rect.localName === "rect" &&
          text.localName === "text" &&
          !rect.childElementCount &&
          !text.childElementCount,
        "g は rect と text の組のみ",
      );
      only(rect, ["width", "height", "fill"]);
      only(text, []);
      node = box(el.id, ...translation(el), attr(rect, "width"), attr(rect, "height"));
      node.label = label(text.textContent);
      node.backgroundColor = rect.getAttribute("fill") ?? node.backgroundColor;
    } else {
      requireValue(
        el.localName === "text" && !el.childElementCount,
        "簡略原稿は g、text、path のみ",
      );
      only(el, ["x", "y", "id", "fill"]);
      const x = attr(el, "x"),
        y = attr(el, "y");
      if (!el.id) {
        only(el, ["x", "y"]);
        items.push({
          id: "note-" + items.length,
          x,
          y: y - 10,
          type: "text",
          ...label(el.textContent, 18),
          textAlign: "center",
        });
        continue;
      }
      node = box(el.id, x - 84, y - 28, 168, 56);
      node.label = label(el.textContent);
      node.backgroundColor = el.getAttribute("fill") ?? node.backgroundColor;
    }
    requireValue(node.id && !nodes.has(node.id), "箱の ID が空または重複しています");
    node.roughness = 1;
    nodes.set(node.id, node);
    items.push(node);
  }
  for (const edge of edges) {
    const id = edge.getAttribute("data-edge") ?? "";
    const pair = id.split("->");
    const [a, b] = pair.map((k) => nodes.get(k));
    requireValue(pair.length === 2 && a && b && a !== b, id + ": 接続先が不正です");
    const via = edge.hasAttribute("data-via")
      ? edge
          .getAttribute("data-via")
          .trim()
          .split(/\s+/)
          .map((p) => {
            const xy = p.split(",").map(number);
            requireValue(xy.length === 2, id + ": data-via は x,y の列です");
            return xy;
          })
      : [];
    const points = routeBoxes(a, b, via);
    items.push(line(id, points, a.id, b.id));
  }
  return { items, warnings: [], files: {} };
}

/** @returns {Drawing} */
export function parseProfile({ source, profile }) {
  const root = parseXml(source);
  if (profile === "compact") return compact(root);
  if (root.hasAttribute("data-d2-version") || root.classList.contains("flowchart"))
    return generatedDiagram(root);
  if (root.classList.contains("marks")) return chart(root);
  // 通常 SVG が読める場合、編集可能な図形を優先する。
  try {
    return readSvg(source);
  } catch (err) {
    if (root.querySelector("text,metadata") || !root.querySelector("path")) throw err;
    const drawing = { items: [], warnings: [], files: {} };
    icon(drawing, root, "icon", 0, 0, attr(root, "width"), attr(root, "height"));
    return drawing;
  }
}
