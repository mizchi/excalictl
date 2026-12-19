import type { Attributes } from "./xml.ts";
import type { LayoutBox, Edge } from "./layout.ts";
import type { Item, Operation, SourceResult } from "./types.ts";
import { requireValue as check, number, translation } from "./drawing.ts";
import { directions, plan, rule, routeBoxes } from "./layout.ts";
import { escapeXml, sourceEditor, staticRoot } from "./xml.ts";
import { readSvg } from "./svg.ts";

const num = (el: Element, k: string, def = "0") =>
  number((el.getAttribute(k) ?? def).replace(/px$/, ""));
const shift = (el: Element) => (el.hasAttribute("transform") ? translation(el) : [0, 0]);
const fmt = (n: number) => Number(n.toFixed(6));

// 編集用の属性は原稿にだけ残し、変換器には解決した座標を渡す。
export function resolveLayout({ source, compact }: { source: string; compact: boolean }) {
  const result = patchSvg({ source, layout: true, ops: [], compact });
  const root = staticRoot(result.svg);
  const keys = [...directions, "gap", "fixed"].map((k) => "data-" + k);
  const ids = new Set(result.boxes.map((b) => b.id));
  for (const el of root.querySelectorAll(keys.map((k) => "[" + k + "]").join(","))) {
    check(
      el.parentElement === root && ids.has(el.getAttribute("data-node") ?? el.id),
      "制約は直下の箱に指定してください",
    );
    for (const k of keys) el.removeAttribute(k);
  }
  return { source: root.outerHTML, warnings: result.warnings };
}

function readBox(el: Element, compact: boolean, lookup: (id: string) => Item | undefined) {
  const id = el.getAttribute("data-node") ?? el.id;
  const [dx, dy] = shift(el);
  let shape: Element | null = el;
  if (el.localName === "g") shape = el.querySelector(":scope > rect, :scope > use");
  if (!shape) return null;
  const attrs = directions.filter((k) => el.hasAttribute("data-" + k));
  check(
    attrs.length <= 1 && (attrs.length || !el.hasAttribute("data-gap")),
    id + ": 相対配置の指定が不正です",
  );
  const constraint = attrs.length
    ? rule(attrs[0], el.getAttribute("data-" + attrs[0]), num(el, "data-gap", "64"))
    : null;
  const pinned = el.getAttribute("data-fixed") === "true";
  const base = { id, rule: constraint, pinned, dx, dy, el };
  if (shape.localName === "use") {
    const item = lookup(id);
    check(
      item?.type === "rectangle" && item.width !== undefined && item.height !== undefined,
      id + ": 箱の寸法が不明です",
    );
    return { ...base, x: item.x, y: item.y, width: item.width, height: item.height };
  }
  const centered = compact && el.localName === "text";
  const width = centered ? 168 : num(shape, "width"),
    height = centered ? 56 : num(shape, "height");
  const [tx, ty] = shape === el ? [0, 0] : shift(shape);
  return {
    ...base,
    width,
    height,
    x: dx + tx + num(shape, "x") - (centered ? 84 : 0),
    y: dy + ty + num(shape, "y") - (centered ? 28 : 0),
  };
}

type SourceBox = NonNullable<ReturnType<typeof readBox>>;
type Editor = ReturnType<typeof sourceEditor>;
function writeBox(old: SourceBox, b: LayoutBox, compact: boolean, edit: Editor) {
  const { el } = old;
  const changes: Attributes = {};
  if (b.x !== old.x || b.y !== old.y || (b.rule && !b.pinned)) {
    if (el.localName === "g") {
      changes.transform =
        "translate(" + fmt(b.x - old.x + old.dx) + " " + fmt(b.y - old.y + old.dy) + ")";
    } else {
      const centered = compact && el.localName === "text";
      if (b.x !== old.x || !el.hasAttribute("x"))
        changes.x = fmt(b.x - old.dx + (centered ? 84 : 0));
      if (b.y !== old.y || !el.hasAttribute("y"))
        changes.y = fmt(b.y - old.dy + (centered ? 28 : 0));
    }
  }
  if (b.rule && (b.rule !== old.rule || b.pinned !== old.pinned)) {
    if (old.rule) changes["data-" + old.rule.direction] = null;
    changes["data-" + b.rule.direction] = b.rule.target;
    changes["data-gap"] = b.rule.gap;
    changes["data-fixed"] = b.pinned ? "true" : null;
  }
  edit.attrs(el, changes);
}

function createBox(b: LayoutBox, text: string, compact: boolean) {
  let attrs = b.rule
    ? " data-" + b.rule.direction + '="' + b.rule.target + '" data-gap="' + b.rule.gap + '"'
    : "";
  if (b.rule && b.pinned) attrs += ' data-fixed="true"';
  if (compact)
    return (
      '<text id="' +
      b.id +
      '" x="' +
      fmt(b.x + 84) +
      '" y="' +
      fmt(b.y + 28) +
      '"' +
      attrs +
      ">" +
      escapeXml(text) +
      "</text>"
    );
  return (
    '<g data-node="' +
    b.id +
    '" transform="translate(' +
    fmt(b.x) +
    " " +
    fmt(b.y) +
    ')"' +
    attrs +
    ">" +
    '<rect width="168" height="56" fill="#f1f3f5" stroke="#1e1e1e"/>' +
    '<text x="84" y="34" text-anchor="middle" font-size="18" fill="#1e1e1e">' +
    escapeXml(text) +
    "</text></g>"
  );
}

function updateEdges(
  root: Element,
  originals: Map<string, Element>,
  result: ReturnType<typeof plan>,
  edit: Editor,
  compact: boolean,
  layout: boolean,
) {
  const { nodes, edges, warnings } = result;
  const split = new Set<string>(),
    seen = new Set<string>();
  let marker: string | undefined;
  for (const e of edges.values()) {
    const key = e.original ?? e.id;
    const el = originals.get(key)!;
    const path = el.localName === "path";
    if (!e.dirty && !(layout && path && !el.getAttribute("d"))) continue;
    check(
      (path || el.localName === "line") && !el.closest("[transform]"),
      key + ": 変換付きの辺は更新できません",
    );
    const changes: Attributes = {};
    if (e.original) {
      check(!el.childNodes.length, key + ": 子要素のある辺を分割できません");
      changes["data-edge"] = e.id;
    }
    if (!compact) {
      const [[x, y], [u, v]] = routeBoxes(nodes.get(e.from)!, nodes.get(e.to)!).map((p) =>
        p.map(fmt),
      );
      if (path) {
        const d = el.getAttribute("d");
        if (d && !/^M[-+.\de,\s]+L[-+.\de,\s]+$/i.test(d) && !seen.has(key)) {
          warnings.push(key + ": 元の曲線・中継点を直線に置き換えます");
          seen.add(key);
        }
        changes.d = "M" + x + " " + y + "L" + u + " " + v;
        if (!d) {
          if (!el.closest("[stroke]")) changes.stroke = "#1e1e1e";
          if (!el.closest("[marker-end]")) {
            if (!marker) {
              marker = "layout-tip";
              while (root.ownerDocument.getElementById(marker)) marker += "-1";
              edit.append(
                root,
                '<defs><marker id="' +
                  marker +
                  '" orient="auto" markerWidth="10" markerHeight="10" refX="9" refY="5"><path d="M1 1L9 5L1 9" stroke="#1e1e1e" fill="none"/></marker></defs>',
              );
            }
            changes["marker-end"] = "url(#" + marker + ")";
          }
        }
      } else Object.assign(changes, { x1: x, y1: y, x2: u, y2: v });
    } else if (e.original && el.hasAttribute("data-via")) {
      if (!split.has(key)) warnings.push(key + ": 分割時に中継点を省略します");
      changes["data-via"] = null;
    }
    if (split.has(key)) {
      const copy = edit.attrs(el, { ...changes, id: null }, true);
      edit.after(el, copy + (copy.endsWith("/>") ? "" : "</" + el.localName + ">"));
    } else edit.attrs(el, changes);
    if (e.original) split.add(key);
  }
}

function expandView(root: Element, boxes: LayoutBox[], edit: Editor) {
  if (!boxes.length || !root.hasAttribute("viewBox")) return;
  const view = root
    .getAttribute("viewBox")!
    .trim()
    .split(/[,\s]+/)
    .map(number);
  check(view.length === 4 && view[2] > 0 && view[3] > 0, "viewBox が不正です");
  const [x, y, w, h] = view;
  const left = Math.min(x, ...boxes.map((b) => b.x - 8)),
    top = Math.min(y, ...boxes.map((b) => b.y - 8));
  const right = Math.max(x + w, ...boxes.map((b) => b.x + b.width + 8)),
    bottom = Math.max(y + h, ...boxes.map((b) => b.y + b.height + 8));
  if (left !== x || top !== y || right !== x + w || bottom !== y + h) {
    edit.attrs(root, { viewBox: [left, top, right - left, bottom - top].map(fmt).join(" ") });
  }
}

export function patchSvg({
  source,
  ops,
  layout,
  compact,
}: {
  source: string;
  ops: readonly Operation[];
  layout: boolean;
  compact: boolean;
}): SourceResult {
  const root = staticRoot(source);
  const edit = sourceEditor(source, root);
  const ids = new Map<string, Element>();
  for (const el of root.querySelectorAll("[id],[data-node]")) {
    for (const key of new Set([el.id, el.getAttribute("data-node")])) {
      if (!key) continue;
      check(!ids.has(key), key + ": ID が重複しています");
      ids.set(key, el);
    }
  }
  const geometry = layout || ops.some(([type]) => type !== "text");
  const boxes: SourceBox[] = [],
    links: Edge[] = [],
    originals = new Map<string, Element>();
  if (geometry) {
    let items: Item[] | undefined;
    const lookup = (id: string) => {
      if (!items) {
        const parsed = readSvg(source);
        check("items" in parsed, "通常の SVG を指定してください");
        items = parsed.items;
      }
      return items.find((e) => e.id === id);
    };
    for (const el of root.children) {
      if (!(el.id || el.hasAttribute("data-node"))) continue;
      if (el.localName === "rect" || el.localName === "g" || (compact && el.localName === "text")) {
        const b = readBox(el, compact, lookup);
        if (b) boxes.push(b);
      }
    }
    for (const el of root.querySelectorAll("[data-edge]")) {
      const id = el.getAttribute("data-edge")!;
      const pair = id.split("->");
      check(pair.length === 2 && !originals.has(id), id + ": 辺の指定が不正です");
      links.push({ id, from: pair[0], to: pair[1] });
      originals.set(id, el);
    }
  }
  const result = plan(boxes, links, ops);
  const { nodes, texts, moved, warnings } = result;
  for (const old of boxes) writeBox(old, nodes.get(old.id)!, compact, edit);
  for (const [id, text] of texts) {
    const b = nodes.get(id);
    if (b?.added) {
      check(!ids.has(id), id + ": ID が重複しています");
      edit.append(root, createBox(b, text, compact));
      continue;
    }
    const el = ids.get(id);
    const targets = el?.localName === "text" ? [el] : el?.querySelectorAll(":scope > text");
    check(targets?.length === 1, id + ": 文字を一意に特定できません");
    edit.content(targets[0], text);
  }
  updateEdges(root, originals, result, edit, compact, layout);
  expandView(
    root,
    [...moved].map((id) => nodes.get(id)!),
    edit,
  );
  const svg = edit.finish();
  return {
    svg,
    warnings,
    boxes: [...nodes.values()].map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
  };
}
