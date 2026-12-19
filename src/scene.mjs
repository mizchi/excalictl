import { inflateSync } from "node:zlib";

export const maxBytes = 2 * 1024 * 1024;
export function check(ok, message) {
  if (!ok) throw new Error(message);
}

// v2 の payload は JSON 自体も 1 文字 1 バイト。解凍サイズを SDK に渡す前に制限する。
export function decode(payload) {
  try {
    const bytes = Buffer.from(payload, "base64");
    check(bytes.toString("base64") === payload, "base64");
    const envelope = JSON.parse(bytes.toString("latin1"));
    check(
      envelope.version === "1" &&
        envelope.encoding === "bstring" &&
        typeof envelope.compressed === "boolean" &&
        typeof envelope.encoded === "string" &&
        !/[\u0100-\uffff]/.test(envelope.encoded),
      "形式",
    );
    const data = Buffer.from(envelope.encoded, "latin1");
    const raw = envelope.compressed ? inflateSync(data, { maxOutputLength: maxBytes }) : data;
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch (err) {
    throw new Error("metadata payload を読めません: " + err.message);
  }
}

const range = (n, min = -50000, max = 50000) => Number.isFinite(n) && n >= min && n <= max;
const validId = (id) =>
  typeof id === "string" &&
  /^[\w.-]{1,120}(?:->[\w.-]{1,120})?$/.test(id) &&
  !(id in Object.prototype);
const color = (s) => typeof s === "string" && /^(?:#[\da-f]{3}|#[\da-f]{6}|transparent)$/i.test(s);
const point = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => range(v));
const shapes = ["rectangle", "ellipse", "diamond"];
const types = [...shapes, "line", "arrow", "text", "image"];
const keys = (value, allowed, where) => {
  check(value && typeof value === "object" && !Array.isArray(value), where);
  for (const key of Object.keys(value))
    check(allowed.split(" ").includes(key), where + ": 未対応の属性 " + key);
};
const base =
  "id type x y width height angle strokeColor backgroundColor fillStyle strokeWidth strokeStyle roughness opacity groupIds frameId index roundness seed version versionNonce isDeleted boundElements updated link locked";
const extra = {
  image: "fileId status scale crop",
  text: "fontSize fontFamily text textAlign verticalAlign containerId originalText autoResize lineHeight",
  line: "points lastCommittedPoint startBinding endBinding startArrowhead endArrowhead elbowed",
};

export function validText(s) {
  return (
    typeof s === "string" &&
    s.trim() &&
    s.length <= 2048 &&
    !/[^\t\n\u0020-\ufffd]/.test(s) &&
    s.isWellFormed()
  );
}

export function checkScene(scene) {
  keys(scene, "type version source files appState elements", "scene");
  check(scene.type === "excalidraw" && scene.version === 2, "Excalidraw v2 のみ対応しています");
  checkFiles(scene.files ?? {}, scene.elements);
  const state = scene.appState ?? {};
  keys(state, "viewBackgroundColor gridSize gridStep gridModeEnabled", "appState");
  check(color(state.viewBackgroundColor ?? "#ffffff"), "viewBackgroundColor");
  check(
    range(state.gridSize ?? 20, 1) &&
      range(state.gridStep ?? 5, 1) &&
      typeof (state.gridModeEnabled ?? false) === "boolean",
    "grid",
  );
  checkItems(scene.elements, true);
}

// 画像は自前でラスタライズした小さな PNG のみ。元 SVG は埋め込まない。
export function checkFiles(files, items) {
  check(
    Array.isArray(items) && files && typeof files === "object" && !Array.isArray(files),
    "files",
  );
  const ids = new Set(items.filter((e) => e.type === "image").map((e) => e.fileId));
  check(ids.size === Object.keys(files).length && ids.size <= 32, "PNG の欠落、余剰または上限超過");
  for (const id of ids) {
    const file = files[id];
    check(
      validId(id) &&
        file?.id === id &&
        file.mimeType === "image/png" &&
        Number.isSafeInteger(file.created) &&
        typeof file.dataURL === "string" &&
        file.dataURL.startsWith("data:image/png;base64,"),
      "未対応の PNG です",
    );
    keys(file, "id mimeType created dataURL", id);
    const data = file.dataURL.slice(22);
    const bytes = Buffer.from(data, "base64");
    check(
      data === bytes.toString("base64") &&
        bytes.length > 44 &&
        bytes.toString("hex", 0, 16) === "89504e470d0a1a0a0000000d49484452" &&
        range(bytes.readUInt32BE(16), 1, 512) &&
        range(bytes.readUInt32BE(20), 1, 512) &&
        bytes.toString("hex", bytes.length - 12) === "0000000049454e44ae426082",
      id + ": PNG が不正です",
    );
  }
}

export function checkItems(items, native = false) {
  check(
    Array.isArray(items) && items.length && items.length <= 500,
    "要素数は 1〜500 にしてください",
  );
  const byId = new Map(items.map((e) => [e.id, e]));
  check(byId.size === items.length, "ID が重複しています");
  let pointCount = 0;
  for (const e of items) {
    const { id, type } = e;
    const line = type === "arrow" || type === "line";
    check(validId(id) && types.includes(type), "未対応の図形または ID: " + type + " " + id);
    check(range(e.x) && range(e.y), id + ": 座標");
    check(color(e.strokeColor) && color(e.backgroundColor ?? "transparent"), id + ": 色");
    check(
      range(e.strokeWidth ?? 1, 0.1, 64) && range(e.roughness ?? 0, 0, 3),
      id + ": 線の太さまたは roughness",
    );
    if (shapes.includes(type) || type === "image")
      check(range(e.width, 0.1, 10000) && range(e.height, 0.1, 10000), id + ": 幅または高さ");
    if (type === "image")
      check(
        e.status === "saved" &&
          e.crop == null &&
          (!native || (point(e.scale) && e.scale.every((v) => Math.abs(v) === 1))),
        id + ": 未対応の画像です",
      );
    if (line) {
      check(
        Array.isArray(e.points) &&
          e.points.length >= 2 &&
          e.points.length <= 256 &&
          e.points.every(point) &&
          e.points[0].every((v) => v === 0) &&
          e.points.some((p) => p[0] || p[1]),
        id + ": points",
      );
      pointCount += e.points.length;
      check(pointCount <= 5000, "頂点数の上限超過");
    }
    const label = type === "text" ? e : e.label;
    if (label)
      check(
        validText(label.text) && range(label.fontSize, 1, 256),
        id + ": 文字列またはフォントサイズ",
      );
    if (!native) {
      for (const [ref, offset] of [
        [e.start, e.points?.[0]],
        [e.end, e.points?.at(-1)],
      ]) {
        if (!ref) continue;
        const box = byId.get(ref.id);
        check(shapes.includes(box?.type), id + ": 接続先がありません");
        const x = e.x + offset[0] - box.x,
          y = e.y + offset[1] - box.y;
        const gap =
          box.type === "diamond"
            ? (Math.abs((x * 2) / box.width - 1) + Math.abs((y * 2) / box.height - 1) - 1) /
              Math.hypot(2 / box.width, 2 / box.height)
            : Math.max(-x, x - box.width, -y, y - box.height);
        check(gap >= -1 && gap <= 12, id + ": 矢印の端が箱から外れています");
      }
      continue;
    }
    keys(e, base + " " + (line ? extra.line : (extra[type] ?? "")), id);
    check(
      e.link == null && e.frameId == null && !e.isDeleted && !e.elbowed,
      id + ": link / frame / deleted / elbowed は未対応です",
    );
    check(
      range(e.width, 0) && range(e.height, 0) && range(e.angle, -7, 7) && range(e.opacity, 0, 100),
      id + ": 寸法または角度",
    );
    check(
      ["solid", "hachure", "cross-hatch", "zigzag"].includes(e.fillStyle) &&
        ["solid", "dotted", "dashed"].includes(e.strokeStyle),
      id + ": スタイル",
    );
    check(
      [e.seed, e.version, e.versionNonce, e.updated].every(Number.isSafeInteger) &&
        Array.isArray(e.groupIds) &&
        e.groupIds.every(validId) &&
        typeof e.locked === "boolean" &&
        (e.index == null || (typeof e.index === "string" && /^[a-zA-Z0-9]{1,100}$/.test(e.index))),
      id + ": 要素情報",
    );
    if (e.roundness) {
      keys(e.roundness, "type value", id);
      check(
        [1, 2, 3].includes(e.roundness.type) && range(e.roundness.value ?? 0, 0),
        id + ": 角丸",
      );
    }
    if (type === "text") {
      check(
        validText(e.originalText) &&
          range(e.lineHeight, 0.1, 5) &&
          Number.isInteger(e.fontFamily) &&
          range(e.fontFamily, 1, 11) &&
          ["left", "center", "right"].includes(e.textAlign) &&
          ["top", "middle", "bottom"].includes(e.verticalAlign) &&
          typeof e.autoResize === "boolean",
        id + ": 書式",
      );
      if (e.containerId != null) {
        const box = byId.get(e.containerId);
        check(
          shapes.includes(box?.type) &&
            box.boundElements?.some((b) => b.id === id && b.type === type),
          id + ": ラベルの接続が不正です",
        );
      }
    }
    if (line) {
      check(
        e.lastCommittedPoint == null &&
          [e.startArrowhead, e.endArrowhead].every(
            (v) =>
              v == null ||
              [
                "arrow",
                "bar",
                "dot",
                "triangle",
                "circle",
                "diamond",
                "triangle_outline",
                "circle_outline",
                "diamond_outline",
              ].includes(v),
          ),
        id + ": 線の種類",
      );
      for (const b of [e.startBinding, e.endBinding]) {
        if (b == null) continue;
        keys(b, "elementId gap focus fixedPoint", id);
        const box = byId.get(b.elementId);
        check(
          type === "arrow" &&
            shapes.includes(box?.type) &&
            box.boundElements?.some((v) => v.id === id && v.type === type) &&
            range(b.gap, 0) &&
            range(b.focus, -1, 1) &&
            (b.fixedPoint == null || point(b.fixedPoint)),
          id + ": 矢印の接続が不正です",
        );
      }
    }
    check(Array.isArray(e.boundElements ?? []), id + ": boundElements");
    for (const b of e.boundElements ?? []) {
      keys(b, "id type", id);
      const target = byId.get(b.id);
      check(
        target &&
          target.type === b.type &&
          (b.type === "text"
            ? target.containerId === id
            : b.type === "arrow" &&
              [target.startBinding?.elementId, target.endBinding?.elementId].includes(id)),
        id + ": 逆参照が不正です",
      );
    }
  }
}
