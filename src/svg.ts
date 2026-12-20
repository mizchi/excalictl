import { hasCurve, subpaths } from "./path.ts";
import { readIcon } from "./drawing.ts";
import type { Item, ParsedSvg, Point, Label, Drawing } from "./types.ts";

// 対角線が軸に平行で、互いの中点で交わる四角形だけを変換する。
function diamond(points: Point[]) {
  if (points.length !== 4) return;
  const [a, b, c, d] = points;
  if (a[0] + c[0] !== b[0] + d[0] || a[1] + c[1] !== b[1] + d[1]) return;
  if (!(a[0] === c[0] && b[1] === d[1]) && !(a[1] === c[1] && b[0] === d[0])) return;
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const width = Math.max(...xs) - x,
    height = Math.max(...ys) - y;
  if (width && height) return { x, y, width, height };
}
// Chromium の切り離した XML 文書だけを読む。入力の DOM をページに挿入しない。
// 戻り値は { payload, preview } または { items: ExcalidrawElementSkeleton[], warnings }。
export function readSvg(source: string): ParsedSvg {
  function fail(message: string): never {
    throw new Error(message);
  }
  function check(ok: unknown, message: string): asserts ok {
    if (!ok) fail(message);
  }
  const ns = "http://www.w3.org/2000/svg";
  check(!/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(source), "DOCTYPE / ENTITY / PI は扱えません");
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = doc.documentElement;
  check(root.localName === "svg" && !doc.querySelector("parsererror"), "SVG XML が不正です");
  const all = [...doc.querySelectorAll("*")];
  check(all.length <= 6000, "SVG 要素数の上限超過");
  const meta = doc.querySelector("metadata");
  const embedded = !!meta?.innerHTML.trim();
  const allowed: Record<string, string> = {
    svg: "xmlns version viewBox width height",
    metadata: "",
    title: "",
    desc: "",
    defs: "",
    g: "data-node data-group",
    image: "href x y width height preserveAspectRatio",
    rect: "x y width height rx ry",
    circle: "cx cy r",
    ellipse: "cx cy rx ry",
    line: "x1 x2 y1 y2 data-edge",
    polyline: "points data-edge data-freedraw data-pressures",
    polygon: "points",
    path: "d data-edge",
    use: "href x y",
    marker: "viewBox refX refY markerWidth markerHeight orient markerUnits",
    text: "x y",
    ...(embedded && {
      style: "class",
      mask: "",
      symbol: "",
      image: "href preserveAspectRatio width height",
      use: "href x y width height",
    }),
  };
  const common =
    "id transform stroke stroke-width stroke-linecap stroke-linejoin fill font-size font-family text-anchor marker-end".split(
      " ",
    );
  if (embedded)
    common.push(
      "fill-rule",
      "opacity",
      "stroke-opacity",
      "fill-opacity",
      "stroke-dasharray",
      "stroke-dashoffset",
    );
  const ids = new Map<string, Element>();
  const at = (el: Element) =>
    el.id ||
    el.getAttribute("data-node") ||
    el.getAttribute("data-edge") ||
    el.localName + "[" + all.indexOf(el) + "]";
  const num = (value: string, what: string) => {
    const n = Number(value);
    check(
      /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value) &&
        Number.isFinite(n) &&
        Math.abs(n) <= 50000,
      what + ": 数値が範囲外です",
    );
    return n;
  };
  const numbers = (s: string, what: string) =>
    s
      .trim()
      .split(/[ ,\s]+/)
      .map((v) => num(v, what));
  for (const el of all) {
    const tag = el.localName;
    check(
      el.namespaceURI === ns && !el.prefix && Object.hasOwn(allowed, tag),
      "未対応の要素 <" + el.tagName + ">",
    );
    check(tag !== "svg" || el === root, "入れ子の svg は未対応です");
    if (tag === "metadata")
      check(el === meta && el.parentNode === root && !el.childElementCount, "metadata が不正です");
    if (tag === "style")
      check(
        el.parentElement?.localName === "defs" && !el.textContent.trim(),
        "CSS は未対応です。フォントを埋め込まず出力してください",
      );
    if (!["text", "title", "desc", "metadata", "style"].includes(tag)) {
      check(
        ![...el.childNodes].some((n) => [3, 4].includes(n.nodeType) && n.textContent?.trim()),
        at(el) + ": 不明な文字列",
      );
    }
    if (!["svg", "g", "defs", "marker", "mask", "symbol"].includes(tag))
      check(!el.childElementCount, at(el) + ": 子要素は未対応です");
    if (el.hasAttribute("id")) {
      const arrow = tag === "polyline" && el.hasAttribute("marker-end");
      check(
        (/^[\w.-]{1,120}$/.test(el.id) ||
          (arrow && /^[\w.-]{1,120}->[\w.-]{1,120}$/.test(el.id))) &&
          !ids.has(el.id),
        "id が不正または重複: " + el.id,
      );
      ids.set(el.id, el);
    }
    for (const { name, value } of el.attributes) {
      const what = at(el) + " @" + name;
      if (
        !embedded &&
        tag === "use" &&
        el.hasAttribute("data-icon") &&
        (name === "data-icon" || name === "data-size")
      )
        continue;
      const sdkText =
        embedded && tag === "text" && ["style", "direction", "dominant-baseline"].includes(name);
      const vectorStyle =
        ["rect", "ellipse", "circle", "line", "polygon", "polyline", "path"].includes(tag) &&
        (name === "opacity" || name === "stroke-dasharray");
      check(
        allowed[tag].split(" ").includes(name) || common.includes(name) || sdkText || vectorStyle,
        what + " は許可されていません",
      );
      if (name === "style") check(/^white-space:\s*pre;?$/.test(value), what);
      if (name === "href")
        check(
          tag === "image"
            ? /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value)
            : /^#[\w.-]+$/.test(value),
          what + ": 外部参照は未対応です",
        );
      if (name === "marker-end")
        check(/^url\(#[\w.-]+\)$/.test(value), what + ": ローカル参照のみ");
      if (["fill", "stroke"].includes(name))
        check(
          (/^(?:#[\da-f]{3}|#[\da-f]{6}|[a-z]+)$/i.test(value) &&
            CSS.supports("color", value) &&
            !/^(?:inherit|currentcolor|initial|unset|revert)$/i.test(value)) ||
            value === "none",
          what + ": 未対応の色",
        );
      if (name === "transform")
        check(
          embedded
            ? /^[\d ,.()e+\-a-z]+$/i.test(value)
            : /^translate\([^()]+\)$/.test(value) ||
                (["rect", "ellipse", "circle", "polygon"].includes(tag) &&
                  /^rotate\([^()]+\)$/.test(value)),
          what + ": 未対応の変換です",
        );
      if (name === "font-family") check(/^[\w\s,'"\u0080-\uffff-]{1,200}$/.test(value), what);
      if (name === "text-anchor") check(["start", "middle", "end"].includes(value), what);
      if (name === "viewBox") {
        const box = numbers(value, what);
        check(box.length === 4 && box[2] > 0 && box[3] > 0, what);
      }
    }
  }

  if (embedded && meta) {
    const payload = meta.innerHTML
      .trim()
      .match(
        /^<!-- payload-type:application\/vnd\.excalidraw\+json -->\s*<!-- payload-version:2 -->\s*<!-- payload-start -->\s*([a-zA-Z0-9+/]+=*)\s*<!-- payload-end -->$/,
      );
    check(payload, "metadata payload が不正または未対応です");
    meta.remove();
    return { payload: payload[1], preview: root.outerHTML };
  }
  check(!source.includes("payload-start"), "payload が metadata 内にありません");
  check(all.length <= 1000, "SVG 要素数の上限超過");
  const warnings: string[] = [];
  const warn = (el: Element, msg: string) => warnings.push(at(el) + ": " + msg);
  const items: Item[] = [];
  const icons: NonNullable<Drawing["icons"]> = [];
  const files: Drawing["files"] = {};
  const names = new Set<string>();
  const length = (el: Element, key: string, fallback = 0) =>
    num((el.getAttribute(key) ?? String(fallback)).replace(/px$/, ""), at(el) + " @" + key);
  const shift = (el: Element): Point => {
    if (!el.getAttribute("transform")?.startsWith("translate(")) return [0, 0];
    const p = numbers(el.getAttribute("transform")!.slice(10, -1), at(el));
    check(p.length <= 2, at(el) + ": translate");
    return [p[0], p[1] ?? 0];
  };
  const color = (s: string) => {
    if (s === "none" || s === "transparent") return "transparent";
    const ctx = document.createElement("canvas").getContext("2d");
    check(ctx, "Canvas が使えません");
    ctx.fillStyle = s;
    return ctx.fillStyle;
  };
  const view = root.getAttribute("viewBox");
  if (view || root.hasAttribute("width") || root.hasAttribute("height"))
    warn(root, "viewBox と余白は図形の範囲から再計算します");
  let pointCount = 0;
  const append = (el: Element, obj: Item) => {
    pointCount += obj.points?.length ?? 0;
    check(items.length < 500 && pointCount <= 5000, at(el) + ": 要素数または頂点数の上限超過");
    check(!names.has(obj.id), at(el) + ": 要素 ID の重複");
    for (let g = el.parentElement; g; g = g.parentElement) {
      if (g.hasAttribute("data-group")) (obj.groupIds ??= []).push(g.id);
    }
    names.add(obj.id);
    items.push(obj);
  };
  const walk = (
    el: Element,
    dx: number,
    dy: number,
    depth: number,
    container?: { id: string; label: Label },
  ): void => {
    check(depth <= 32, "SVG の入れ子が深すぎます");
    const tag = el.localName;
    const attr = (k: string) => el.getAttribute(k);
    const style = (k: string, fallback: string) =>
      el.closest("[" + k + "]")?.getAttribute(k) ?? fallback;
    const [tx, ty] = shift(el);
    const transform = attr("transform");
    const add = (item: Item) => {
      if (transform?.startsWith("rotate(")) {
        check(
          !container &&
            (item.type === "rectangle" || item.type === "ellipse" || item.type === "diamond"),
          at(el) + ": 回転は単独の矩形・楕円・ひし形のみ",
        );
        const args = numbers(transform.slice(7, -1), at(el));
        check(
          args.length === 1 || args.length === 3,
          at(el) + ": rotate の引数は角度と任意の中心座標です",
        );
        const [deg, cx = 0, cy = 0] = args;
        const angle = (deg * Math.PI) / 180;
        check(Math.abs(angle) <= 7, at(el) + ": 回転角が範囲外です");
        const u = item.x - dx + item.width! / 2 - cx,
          v = item.y - dy + item.height! / 2 - cy;
        item.x += u * (Math.cos(angle) - 1) - v * Math.sin(angle);
        item.y += u * Math.sin(angle) + v * (Math.cos(angle) - 1);
        item.angle = angle;
      }
      append(el, item);
    };
    const x = dx + tx,
      y = dy + ty;
    if (tag === "use" && el.hasAttribute("data-icon")) {
      check(!container, at(el) + ": アイコンは箱に指定できません");
      icons.push(readIcon(el, items.length, x, y));
      return;
    }
    if (tag === "defs") {
      if (el.childElementCount) warn(el, "参照した定義を図形に展開します。定義自体は保持しません");
      return;
    }
    if (tag === "metadata") return;
    if (tag === "title" || tag === "desc") {
      warn(el, "説明文はシーンに含まれません");
      return;
    }
    if (el.hasAttribute("stroke-linejoin") || el.hasAttribute("stroke-linecap"))
      warn(el, "線端と角は Excalidraw の形状になります");
    if (tag === "svg" || (tag === "g" && !attr("data-node"))) {
      if (tag === "g") {
        if (el.hasAttribute("data-group"))
          check(el.id && attr("data-group") === "true", at(el) + ": グループ ID が必要です");
        else warn(el, "グループを展開し、位置と色を各要素に移します");
      }
      for (const child of el.children) walk(child, x, y, depth + 1);
      return;
    }
    const id = container?.id || attr("data-node") || el.id || "svg-" + all.indexOf(el);
    const strokeColor = color(style("stroke", "none"));
    const backgroundColor = color(style("fill", "black"));
    const width = num(style("stroke-width", "1").replace(/px$/, ""), at(el) + " stroke-width");
    const fontSize = num(style("font-size", "16").replace(/px$/, ""), at(el) + " font-size");
    const opacity = num(attr("opacity") ?? "1", at(el) + " opacity");
    check(opacity >= 0 && opacity <= 1, id + ": opacity が範囲外です");
    const pattern = attr("stroke-dasharray");
    let strokeStyle = "solid";
    if (pattern !== null && pattern !== "none") {
      const dash = numbers(pattern, id);
      check(dash.length === 2 && dash[0] >= 0 && dash[1] > 0, id + ": 破線は線と間隔の 2 値のみ");
      strokeStyle = dash[0] <= dash[1] ? "dotted" : "dashed";
      warn(el, "破線・点線の間隔は Excalidraw の標準に合わせます");
    }
    const commonShape = {
      id,
      opacity: Number((opacity * 100).toPrecision(15)),
      strokeStyle,
      strokeColor,
      strokeWidth: width,
      backgroundColor,
      fillStyle: "solid",
      roughness: 0,
      seed: all.indexOf(el) + 1,
    };
    if (tag === "g") {
      const [shape, text] = el.children;
      check(
        el.children.length === 2 &&
          ["rect", "use"].includes(shape.localName) &&
          text.localName === "text",
        id + ": data-node は rect または use と text の組のみ",
      );
      const label = {
        text: text.textContent,
        fontSize: length(text, "font-size", fontSize),
        fontFamily: 2,
        strokeColor: color(text.getAttribute("fill") ?? style("fill", "black")),
      };
      if (shape.localName === "rect") {
        warn(el, "箱と文字をまとめ、ID、フォント、文字の位置を中央ラベルに合わせます");
        // data-node の矩形と文字は 1 つの図形で、グループの階層を増やさない。
        walk(shape, x, y, depth, { id, label });
        return;
      }
      // 手描きの箱の定義は、塗りの四辺と重ね描きした輪郭の組に限る。
      const def = ids.get(shape.getAttribute("href")?.slice(1) ?? "");
      check(
        def?.parentElement?.localName === "defs" &&
          def.localName === "g" &&
          def.children.length === 2,
        id + ": 箱の定義が不正です",
      );
      const [fill, outline] = def.children;
      const d = fill.getAttribute("d") || "";
      check(
        fill.localName === "path" &&
          outline.localName === "path" &&
          /^M[\d .,-]+(?:L[\d .,-]+){3}Z$/i.test(d),
        id + ": 箱の輪郭が未対応です",
      );
      const [bx, by] = shift(def);
      const w = -2 * bx,
        h = -2 * (by + fontSize * 0.3);
      const corners = numbers(d.slice(1, -1).replaceAll("L", " "), id);
      check(
        corners.length === 8 &&
          corners.every((n, i) => Math.abs(n - [0, 0, w, 0, w, h, 0, h][i]) <= 2),
        id + ": 中央揃えの箱を指定してください",
      );
      warn(el, def.id + " の二重線、フォント、位置を標準の長方形と中央ラベルで近似します");
      add({
        ...commonShape,
        type: "rectangle",
        x: x + bx,
        y: y + by,
        width: w,
        height: h,
        backgroundColor: color(shape.getAttribute("fill") || "none"),
        strokeColor: color(outline.getAttribute("stroke") || "black"),
        strokeWidth: length(outline, "stroke-width", 2),
        roughness: 1,
        label,
      });
      return;
    }
    if (tag === "use") {
      const ref = ids.get(attr("href")?.slice(1) ?? "");
      check(
        ref?.localName === "g" &&
          ref.parentNode === root &&
          ref.children.length &&
          [...ref.children].every((p) => p.localName === "path" && p.hasAttribute("data-edge")) &&
          !attr("transform") &&
          Math.abs(length(el, "x")) <= 1 &&
          Math.abs(length(el, "y")) <= 1,
        at(el) + ": 未対応の use",
      );
      warn(el, ref.id + " の重ね描きを 1 本に統合します");
      return;
    }
    if (tag === "image") {
      const dataURL = attr("href");
      check(
        dataURL && attr("preserveAspectRatio") === "none",
        id + ": PNG と preserveAspectRatio=none が必要です",
      );
      const fileId = "png-" + all.indexOf(el);
      files[fileId] = { id: fileId, mimeType: "image/png", dataURL, created: 0 };
      add({
        type: "image",
        id,
        x: x + length(el, "x"),
        y: y + length(el, "y"),
        width: length(el, "width"),
        height: length(el, "height"),
        strokeColor: "transparent",
        fileId,
        status: "saved",
      });
      return;
    }
    if (tag === "rect") {
      if (
        !container &&
        opacity === 1 &&
        !transform?.startsWith("rotate(") &&
        attr("width") === "100%" &&
        attr("height") === "100%" &&
        backgroundColor === "#ffffff" &&
        !x &&
        !y &&
        !length(el, "x") &&
        !length(el, "y") &&
        strokeColor === "transparent"
      ) {
        warn(el, "白い背景をキャンバスに統合します");
        return;
      }
      if (attr("rx") || attr("ry")) warn(el, "rx / ry の角丸を標準の丸みに近似します");
      add({
        ...commonShape,
        ...container,
        type: "rectangle",
        x: x + length(el, "x"),
        y: y + length(el, "y"),
        width: length(el, "width"),
        height: length(el, "height"),
        roundness: attr("rx") || attr("ry") ? { type: 3 } : null,
      });
      return;
    }
    if (tag === "ellipse" || tag === "circle") {
      const rx = length(el, tag === "circle" ? "r" : "rx"),
        ry = length(el, tag === "circle" ? "r" : "ry");
      add({
        ...commonShape,
        type: "ellipse",
        x: x + length(el, "cx") - rx,
        y: y + length(el, "cy") - ry,
        width: 2 * rx,
        height: 2 * ry,
      });
      return;
    }
    if (tag === "text") {
      const anchor = style("text-anchor", "start");
      const text = el.textContent;
      check(text.trim() && !/[\r\n]/.test(text), at(el) + ": 単一行の text のみ");
      warn(
        el,
        "フォントとベースラインを Helvetica 系に合わせます" +
          (strokeColor !== "transparent" ? "。文字の縁取りは失われます" : ""),
      );
      // SDK が textAlign から左端を計算するため、x はアンカーのまま渡す。
      add({
        type: "text",
        id,
        text,
        x: x + length(el, "x"),
        y: y + length(el, "y") - 0.85 * fontSize,
        fontSize,
        fontFamily: 2,
        strokeColor: backgroundColor,
        textAlign: anchor === "middle" ? "center" : anchor === "end" ? "right" : "left",
      });
      return;
    }

    let pts: Point[];
    if (tag === "line")
      pts = [
        [length(el, "x1"), length(el, "y1")],
        [length(el, "x2"), length(el, "y2")],
      ];
    else if (tag === "polyline" || tag === "polygon") {
      const coords = numbers(attr("points") || "", at(el));
      check(coords.length >= 4 && coords.length % 2 === 0, at(el) + ": points が不正です");
      pts = Array.from({ length: coords.length / 2 }, (_, i): Point => [
        coords[i * 2],
        coords[i * 2 + 1],
      ]);
      if (tag === "polygon") {
        if (pts[0][0] === pts.at(-1)![0] && pts[0][1] === pts.at(-1)![1]) pts.pop();
        const box = diamond(pts);
        if (box && !style("marker-end", "")) {
          add({ ...commonShape, type: "diamond", ...box, x: x + box.x, y: y + box.y });
          return;
        }
        pts.push(pts[0]);
      }
    } else if (tag === "path") {
      const d = (attr("d") || "").trim();
      const parts = subpaths(d, at(el));
      if (parts.length > 1) {
        check(
          backgroundColor === "transparent" &&
            strokeColor !== "transparent" &&
            !style("marker-end", "") &&
            !el.hasAttribute("data-edge"),
          at(el) + ": 塗りまたは矢印がある複合パスには対応していません",
        );
        warn(el, "複合パスを " + parts.length + " 本の線に分割してグループにします");
        for (const [i, part] of parts.entries()) {
          const [u, v] = part.points[0];
          add({
            ...commonShape,
            id: id + "." + (i + 1),
            type: "line",
            x: x + u,
            y: y + v,
            groupIds: [id],
            points: part.points.map(([a, b]) => [a - u, b - v]),
            ...(hasCurve(part.d) && { customData: { excalictl: { d: part.d } } }),
          });
        }
        if (hasCurve(d)) warn(el, "曲線を折れ線で近似します");
        return;
      }
      pts = parts[0].points;
      if (hasCurve(d)) warn(el, "曲線を折れ線で近似します");
    } else fail(at(el) + ": 変換できません");
    check(pts.length >= 2, at(el) + ": 線の点が不足しています");
    const marker = style("marker-end", "");
    const edge = attr("data-edge");
    if (el.hasAttribute("data-freedraw") || el.hasAttribute("data-pressures")) {
      const simulation = attr("data-freedraw");
      check(
        (simulation === "simulate" || simulation === "pen") &&
          opacity === 1 &&
          strokeStyle === "solid" &&
          !marker &&
          !edge &&
          strokeColor !== "transparent" &&
          backgroundColor === "transparent",
        id + ": 手描き線が不正です",
      );
      const pressures = el.hasAttribute("data-pressures")
        ? numbers(attr("data-pressures")!, id)
        : [];
      check(pts.length <= 5000, id + ": 頂点数の上限超過");
      const [u, v] = pts[0];
      const span = (i: number) => {
        const coords = pts.map((p) => p[i]);
        return Math.max(...coords) - Math.min(...coords);
      };
      add({
        ...commonShape,
        type: "freedraw",
        x: x + u,
        y: y + v,
        width: span(0),
        height: span(1),
        points: pts.map(([a, b]) => [a - u, b - v]),
        simulatePressure: simulation === "simulate",
        pressures,
      });
      return;
    }
    if (marker) {
      const def = ids.get(marker.slice(5, -1));
      check(
        def?.localName === "marker" &&
          def.parentElement?.localName === "defs" &&
          def.children.length === 1 &&
          def.firstElementChild?.localName === "path",
        at(el) + ": marker が不正です",
      );
      warn(el, "marker " + def.id + " を標準の矢尻に置き換えます");
    }
    const [u, v] = pts[0];
    let closed = pts.at(-1)![0] === u && pts.at(-1)![1] === v;
    if (strokeColor === "transparent") {
      check(
        pts.length > 2 && backgroundColor !== "transparent" && !marker && !edge,
        at(el) + ": 不可視の線",
      );
      if (!closed) {
        pts.push(pts[0]);
        closed = true;
        warn(el, "塗りを残すため始点と終点を閉じます");
      }
    }
    if (!closed && pts.length > 2 && backgroundColor !== "transparent")
      warn(el, "閉じていない線の塗りを省略します");
    if (closed && backgroundColor !== "transparent") warn(el, "塗りの規則は evenodd になります");
    if (marker && !edge) warn(el, "data-edge がないため矢印は箱に追従しません");
    const line: Item = {
      ...commonShape,
      type: marker || edge ? "arrow" : "line",
      backgroundColor: closed ? backgroundColor : "transparent",
      x: x + u,
      y: y + v,
      points: pts.map(([a, b]) => [a - u, b - v]),
    };
    if (tag === "path" && line.type === "line" && hasCurve(attr("d")!))
      line.customData = { excalictl: { d: attr("d")!.trim() } };
    if (edge) {
      const pair = edge.split("->");
      check(pair.length === 2 && marker, at(el) + ": data-edge と marker-end が必要です");
      line.id = tag === "polyline" && el.id ? el.id : edge;
      line.start = { id: pair[0] };
      line.end = { id: pair[1] };
    }
    add(line);
  };
  walk(root, 0, 0, 0);
  return { items, warnings, files, ...(icons.length && { icons }) };
}
