import type { Drawing, Item, Point } from "./types.ts";
// 生成 SVG 用の読み取り専用アダプター。CSS と描画命令は元のページへ挿入しない。
import {
  requireValue as check,
  number,
  attr,
  translation,
  parseXml,
  ink,
  box,
  label,
  line,
} from "./drawing.ts";
import { readSvg } from "./svg.ts";

type Bounds = [number, number, number, number];
const geometry = (el: Element): Bounds => [
  attr(el, "x"),
  attr(el, "y"),
  attr(el, "width"),
  attr(el, "height"),
];
const color = (value: string | null) => {
  check(value, "色が指定されていません");
  if (value === "none") return "transparent";
  if (value === "currentColor") return ink;
  check(/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value), "単色のみ対応しています");
  return value;
};
const numbers = (s: string) =>
  s
    .trim()
    .split(/[,\s]+/)
    .map(number);

// 外部の画像を読み込まない。パスと基本図形だけを最大 512px のキャンバスに再構成する。
export function icon(
  drawing: Drawing,
  root: Element,
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const view = numbers(root.getAttribute("viewBox") ?? "");
  const [vx, vy, w, h] = view;
  check(
    view.length === 4 &&
      w >= 1 &&
      h >= 1 &&
      width > 0 &&
      height > 0 &&
      width <= 512 &&
      height <= 512,
    id + ": アイコンの寸法",
  );
  check(drawing.items.filter((e) => e.type === "image").length < 32, "アイコンが多すぎます");
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    512 / Math.max(w, h),
    Math.max(2, (id === "icon" ? 384 : 128) / Math.max(w, h)),
  );
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext("2d");
  check(ctx, "Canvas が使えません");
  ctx.scale(scale, scale);
  ctx.translate(-vx, -vy);
  for (const el of [root, ...root.querySelectorAll("*")]) {
    const tag = el.localName;
    const attrs: Record<string, string> = {
      svg: "xmlns viewBox width height",
      g: "",
      path: "d",
      rect: "x y width height rx ry",
      circle: "cx cy r",
    };
    check(
      Object.hasOwn(attrs, tag) && (tag !== "svg" || el === root),
      "未対応のアイコン要素 " + tag,
    );
    for (const a of el.attributes) {
      check(
        (attrs[tag] + " fill stroke stroke-width stroke-linecap stroke-linejoin")
          .split(" ")
          .includes(a.name),
        "未対応のアイコン属性 " + a.name,
      );
    }
    if (["svg", "g"].includes(tag)) continue;
    const style = (key: string, fallback: string) =>
      el.closest("[" + key + "]")?.getAttribute(key) ?? fallback;
    const d = el.getAttribute("d") ?? "";
    if (tag === "path")
      check(d && d.length <= 50000 && /^[Mm][MLHVCSQTAZ\d e.,+\s-]+$/i.test(d), id + ": path");
    const p = tag === "path" ? new Path2D(d!) : new Path2D();
    if (tag === "rect") p.roundRect(...geometry(el), number(el.getAttribute("rx") ?? "0"));
    if (tag === "circle") p.arc(attr(el, "cx"), attr(el, "cy"), attr(el, "r"), 0, 2 * Math.PI);
    ctx.fillStyle = color(style("fill", "#000"));
    ctx.strokeStyle = color(style("stroke", "none"));
    ctx.lineWidth = number(style("stroke-width", "1"));
    ctx.lineCap = style("stroke-linecap", "butt") as CanvasLineCap;
    ctx.lineJoin = style("stroke-linejoin", "miter") as CanvasLineJoin;
    ctx.fill(p);
    ctx.stroke(p);
  }
  check(
    ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v),
    id + ": 空の画像",
  );
  const fileId = "png-" + id;
  drawing.files[fileId] = {
    id: fileId,
    mimeType: "image/png",
    dataURL: canvas.toDataURL(),
    created: 1,
  };
  drawing.items.push({
    id,
    type: "image",
    fileId,
    x,
    y,
    width,
    height,
    strokeColor: "transparent",
    status: "saved",
  });
  drawing.rasterized = true;
  drawing.warnings.push(
    id + ": アイコンを PNG に変換します。内部のパスと拡大時の精度は保持できません",
  );
}

function inspect(root: Element, tags: string) {
  const allowed = new Set(tags.split(" "));
  for (const el of [root, ...root.querySelectorAll("*")]) {
    check(allowed.has(el.localName), "未対応の要素 " + el.localName);
    for (const { name, value } of el.attributes) {
      check(!/^on|:href$|^xml:base$/i.test(name), "未対応の属性 " + name);
      if (name === "href")
        check(
          el.localName === "image" && /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/.test(value),
          "不正な画像参照",
        );
      check(!/url\s*\(\s*(?!#[\w.-]+\))|@import/i.test(value), "外部参照は未対応です");
    }
    if (el.localName === "style") {
      const css = el.textContent
        .replace(/url\("data:application\/font-woff;base64,[A-Za-z0-9+/=]+"\)/g, "")
        .replace(/url\(#[\w.-]+\)/g, "");
      check(!/url\s*\(|@import/i.test(css), "外部スタイルは未対応です");
    }
  }
}

function bounds(el: Element | null): Bounds {
  check(el, "図形がありません");
  if (el.localName === "rect" || el.localName === "image") return geometry(el);
  if (el.localName === "polygon") {
    const coords = numbers(el.getAttribute("points") ?? "");
    check(coords.length <= 512 && coords.length % 2 === 0, "多角形の座標が不正です");
    const xs = coords.filter((_, i) => i % 2 === 0),
      ys = coords.filter((_, i) => i % 2 === 1);
    return [0, 0, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  }
  // DOM に追加せず、輪郭のサンプルから外接矩形を求める。
  check(el instanceof SVGGeometryElement, "未対応の輪郭です");
  const length = el.getTotalLength();
  check(length > 0 && length < 100000, "輪郭の長さが不正です");
  const points = Array.from({ length: 129 }, (_, i) => el.getPointAtLength((i * length) / 128));
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}

function route(path: Element): Point[] {
  const d = path.getAttribute("d") ?? "";
  const commands = d.match(/[MLSQ][^MLSQ]*/g) ?? [];
  check(
    commands.length <= 256 &&
      commands.join("") === d &&
      d.startsWith("M") &&
      !d.slice(1).includes("M"),
    "未対応の接続パス",
  );
  return commands.map((cmd) => {
    const coords = numbers(cmd.slice(1));
    check(coords.length === ("SQ".includes(cmd[0]) ? 4 : 2), "接続パスの座標が不正です");
    return [coords[coords.length - 2], coords[coords.length - 1]];
  });
}

const note = (id: string, text: string, x: number, y: number, size: number): Item => ({
  ...label(text, size),
  id,
  type: "text",
  x,
  y: y - size * 0.58,
  textAlign: "center",
});

function caption(id: string, text: string, x: number, y: number, size: number): Item {
  const ctx = document.createElement("canvas").getContext("2d");
  check(ctx, "Canvas が使えません");
  ctx.font = size + "px Helvetica";
  const w = Math.ceil(ctx.measureText(text).width) + 12,
    h = Math.ceil(size * 1.15) + 10;
  return {
    ...box(id, x - w / 2, y - h / 2, w, h),
    strokeColor: "transparent",
    backgroundColor: "#ffffff",
    label: label(text, size),
  };
}

function groupIcon(items: Item[], node: Item) {
  for (const item of items.slice(items.indexOf(node))) item.groupIds = [node.id + ".group"];
}

function mermaid(root: Element, drawing: Drawing) {
  const { items, warnings } = drawing;
  const size = number(
    root.querySelector("style")?.textContent.match(/font-size:\s*([\d.]+)px/)?.[1] ?? "16",
  );
  const ids = new Set<string>();
  for (const el of root.querySelectorAll(".nodes > g")) {
    const id = el.id.match(/-flowchart-([\w.-]+)-\d+$/)?.[1];
    check(id && !ids.has(id), "Mermaid のノード ID が不正です");
    ids.add(id);
    const [x, y] = translation(el);
    const text = el.querySelector("text")?.textContent;
    check(text, id + ": ラベルがありません");
    const svg = el.querySelector("svg");
    if (svg) {
      const width = attr(svg, "width"),
        height = attr(svg, "height");
      const holder = box(id, x - width / 2, y - height / 2 - 14, width, height);
      holder.strokeColor = holder.backgroundColor = "transparent";
      items.push(holder, note(id + ".caption", text, x, y + height / 2 + 4, size));
      icon(drawing, svg, id + ".icon", holder.x, holder.y, width, height);
      groupIcon(items, holder);
      warnings.push(id + ": アイコン・文字と接続用の透明な箱をグループにします");
    } else {
      const shape = el.querySelector(".label-container");
      const [, , w, h] = bounds(shape);
      const node = box(id, x - w / 2, y - h / 2, w, h);
      node.label = label(text, size);
      items.push(node);
    }
  }
  const edges = new Map<string, string>();
  for (const el of root.querySelectorAll("path[data-edge]")) {
    const key = el.getAttribute("data-id")?.match(/^L_(.+)_(\d+)$/);
    const candidates = [...ids].filter(
      (id) => key && key[1].startsWith(id + "_") && ids.has(key[1].slice(id.length + 1)),
    );
    check(
      key && candidates.length === 1 && el.hasAttribute("marker-end"),
      "Mermaid の接続先を一意に決められません",
    );
    const a = candidates[0],
      b = key[1].slice(a.length + 1);
    const id = a + "->" + b + (key[2] === "0" ? "" : "." + key[2]);
    edges.set(el.getAttribute("data-id")!, id);
    items.push(line(id, route(el), a, b));
  }
  for (const el of root.querySelectorAll("g.edgeLabel")) {
    const text = el.querySelector("text");
    if (!text) continue;
    const edge = edges.get(el.querySelector("[data-id]")?.getAttribute("data-id") ?? "");
    check(edge, "ラベルの接続先がありません");
    items.push(caption(edge + ".caption", text.textContent, ...translation(el), size));
  }
  for (const el of root.querySelectorAll("text.flowchartTitleText")) {
    items.push(note("diagram.title", el.textContent, attr(el, "x"), attr(el, "y"), size));
  }
}

function d2(root: Element, drawing: Drawing) {
  const { items, warnings } = drawing;
  const layer = root.querySelector("svg.d2-svg");
  check(layer, "D2 の図がありません");
  const groups = [...layer.querySelectorAll(":scope > g")].map((g): [string, Element] => [
    atob(g.getAttribute("class") ?? "").replaceAll("&gt;", ">"),
    g,
  ]);
  const nodes = groups.filter(([, g]) => g.querySelector(".shape"));
  const lifelines = groups.some(([key]) => key.includes(" -- "));
  for (const [id, el] of nodes) {
    const shape = el.querySelector(".shape")?.firstElementChild;
    check(shape, id + ": 図形がありません");
    const node = box(id, ...bounds(shape));
    node.strokeColor = color(shape.getAttribute("stroke"));
    node.backgroundColor = color(shape.getAttribute("fill"));
    items.push(node);
    if (shape.localName === "path") {
      if (shape.getAttribute("d")?.split(" L ").length === 5) node.type = "diamond";
      warnings.push(id + ": 輪郭を " + node.type + " に近似します");
    }
    const text = el.querySelector("text");
    const image = el.querySelector("image");
    if (text) {
      const size = number(text.style.fontSize.replace("px", ""));
      const content = text.childElementCount
        ? [...text.children].map((t) => t.textContent).join("\n")
        : text.textContent;
      if (image || nodes.some(([k]) => k.startsWith(id + "."))) {
        items.push(
          note(id + ".caption", content, attr(text, "x"), attr(text, "y") - size * 0.35, size),
        );
        warnings.push(id + ": 見出しは独立した文字にします");
      } else
        node.label = { ...label(content, size), strokeColor: color(text.getAttribute("fill")) };
    }
    if (image) {
      const svg = parseXml(atob(image.getAttribute("href")!.split(",")[1]));
      icon(drawing, svg, id + ".icon", ...geometry(image));
      groupIcon(items, node);
    }
  }
  for (const [key, g] of groups.filter(([, g]) => !g.querySelector(".shape"))) {
    const path = g.querySelector("path.connection");
    check(path, "D2 の接続がありません");
    const points = route(path);
    const lifeline = key.match(/^\(([\w.-]+) -- \)\[0\]$/);
    if (lifeline) {
      items.push({
        ...line(lifeline[1] + ".lifeline", points),
        type: "line",
        strokeStyle: "dashed",
      });
      continue;
    }
    const m = key.match(/^([\w.-]*?)\(([\w.-]+) -> ([\w.-]+)\)\[(\d+)\]$/);
    check(m && path.hasAttribute("marker-end"), "未対応の D2 接続 " + key);
    const a = m[1] + m[2],
      b = m[1] + m[3];
    const id = a + "->" + b + (m[4] === "0" ? "" : "." + m[4]);
    check(
      nodes.some(([k]) => k === a) && nodes.some(([k]) => k === b),
      id + ": 接続先がありません",
    );
    const arrow = line(id, points, lifelines ? null : a, b);
    arrow.strokeColor = color(path.getAttribute("stroke"));
    items.push(arrow);
    if (lifelines) warnings.push(id + ": シーケンス図の矢印はライフラインに追従しません");
    const text = g.querySelector("text");
    if (text) {
      const size = number(text.style.fontSize.replace("px", ""));
      items.push(
        caption(
          id + ".caption",
          text.textContent,
          attr(text, "x"),
          attr(text, "y") - size * 0.35,
          size,
        ),
      );
    }
  }
}

export function generatedDiagram(root: Element): Drawing {
  inspect(
    root,
    "svg style g rect path polygon marker text tspan circle image mask defs filter feDropShadow",
  );
  for (const el of root.querySelectorAll("path,rect,polygon,circle")) {
    check(
      el.closest("marker,defs,mask,.nodes,.edgeLabel,.shape") ||
        el.matches("path.connection,path[data-edge],svg.d2-svg > rect"),
      "未処理の図形 " + el.localName,
    );
  }
  const drawing: Drawing = {
    items: [],
    files: {},
    warnings: [
      "diagram: CSS、背景、余白、マスク、装飾、グループを保持しません。色、文字位置、輪郭と矢印の経路を近似し、辺のラベルは白い箱にします",
    ],
  };
  if (root.hasAttribute("data-d2-version")) d2(root, drawing);
  else mermaid(root, drawing);
  const { items } = drawing;
  check(
    root.querySelectorAll("text").length ===
      items.filter((e) => e.type === "text" || e.label).length,
    "取り込めなかった文字があります",
  );
  check(
    root.querySelectorAll("path[marker-end]").length ===
      items.filter((e) => e.type === "arrow").length,
    "取り込めなかった接続があります",
  );
  check(
    root.querySelectorAll("image, .nodes svg").length ===
      items.filter((e) => e.type === "image").length,
    "取り込めなかった画像があります",
  );
  return drawing;
}

// Vega の出力を通常 SVG の許可リストへ戻す。長いデータ系列は端点を共有して分割する。
export function chart(root: Element): Drawing {
  inspect(root, "svg g line path text rect");
  const rotations = new Set<string>(),
    opacity = new Map<string, number>();
  const warnings = [
    "chart: データ系列を最大256頂点の線に分割します。ARIA、太字、破線、不可視の枠を省略します",
  ];
  for (const [i, el] of [root, ...root.querySelectorAll("*")].entries()) {
    for (const a of Array.from(el.attributes)) {
      if (
        [
          "xmlns:xlink",
          "class",
          "role",
          "stroke-miterlimit",
          "font-weight",
          "stroke-dasharray",
          "pointer-events",
        ].includes(a.name) ||
        a.name.startsWith("aria-")
      )
        el.removeAttribute(a.name);
    }
    if (
      el.localName === "path" &&
      (!el.getAttribute("d") ||
        el.getAttribute("display") === "none" ||
        (!el.hasAttribute("stroke") &&
          !el.hasAttribute("fill") &&
          el.parentElement?.closest("[fill]")?.getAttribute("fill") === "none"))
    ) {
      el.remove();
      continue;
    }
    if (el.localName === "svg" || el.localName === "g") continue;
    el.id = "mark-" + i;
    const transform = el.getAttribute("transform") ?? "";
    const rotated = transform.match(/^translate\(([^)]+)\) rotate\(-90\) translate\(0,-3\)$/);
    if (rotated && el.localName === "text") {
      rotations.add(el.id);
      el.setAttribute("transform", "translate(" + rotated[1] + ")");
    }
    if (el.hasAttribute("opacity")) {
      const alpha = attr(el, "opacity");
      check(alpha >= 0 && alpha <= 1, "不正な透明度");
      opacity.set(el.id, 100 * alpha);
      el.removeAttribute("opacity");
    }
    if (el.localName !== "path") continue;
    const d = el.getAttribute("d") ?? "";
    const dot = /^M([\d.]+),0A\1,\1,0,1,1,-\1,0A\1,\1,0,1,1,\1,0$/.exec(d);
    if (dot) {
      const circle = root.ownerDocument.createElementNS(root.namespaceURI, "circle");
      for (const a of el.attributes) if (a.name !== "d") circle.setAttribute(a.name, a.value);
      circle.setAttribute("r", dot[1]);
      el.replaceWith(circle);
    } else if (d.split("L").length > 256) {
      check(/^M[-.\d,]+(?:L[-.\d,]+)+$/.test(d) && d.length < 100000, "未対応のデータ系列");
      const pts = d.slice(1).split("L");
      for (let j = 0; j < pts.length - 1; j += 255) {
        const part = el.cloneNode(false) as Element;
        part.id += "." + j;
        if (opacity.has(el.id)) opacity.set(part.id, opacity.get(el.id)!);
        part.setAttribute("d", "M" + pts.slice(j, j + 256).join("L"));
        el.before(part);
      }
      el.remove();
    }
  }
  const drawing = readSvg(root.outerHTML);
  check("items" in drawing, "通常の SVG を指定してください");
  for (const item of drawing.items) {
    if (opacity.has(item.id)) item.opacity = opacity.get(item.id);
    if (rotations.has(item.id)) item.angle = -Math.PI / 2;
  }
  drawing.warnings.push(...warnings);
  return drawing;
}
