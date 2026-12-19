// 共通の配置モデル。左上を原点とする矩形だけを扱い、描画や原本への書き戻しは各アダプターに任せる。
import { requireValue as check } from "./drawing.ts";

import type { Box, Direction, Operation, Point } from "./types.ts";

export interface Rule {
  direction: Direction;
  target: string;
  gap: number;
}
export interface LayoutBox extends Box {
  rule?: Rule | null;
  pinned?: boolean;
  between?: [string, string];
  added?: boolean;
}
export interface Edge {
  id: string;
  from: string;
  to: string;
  original?: string;
  dirty?: boolean;
}
export const directions: Direction[] = ["right-of", "left-of", "below", "above"];
const coord = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 50000;
const name = (s: unknown): s is string =>
  typeof s === "string" && /^[\w.-]{1,110}$/.test(s) && !(s in Object.prototype);
const content = (s: unknown) =>
  typeof s === "string" &&
  s.trim() &&
  s.length <= 2048 &&
  s.isWellFormed() &&
  !/[^\u0020-\ufffd]/.test(s);
const center = (b: Box): Point => [b.x + b.width / 2, b.y + b.height / 2];

export function rule(direction: unknown, target: unknown, gap: unknown): Rule {
  const valid = directions.find((d) => d === direction);
  check(
    valid && name(target) && coord(gap) && gap >= 0,
    "相対配置の方向、参照または間隔が不正です",
  );
  return { direction: valid, target, gap };
}

export function validateOps(ops: unknown): asserts ops is readonly Operation[] {
  check(Array.isArray(ops) && ops.length <= 250, "操作は250件以内の配列で指定してください");
  for (const [i, op] of ops.entries()) {
    const where = "操作 " + (i + 1) + " が不正です";
    check(Array.isArray(op), where);
    const [type, id, a, b, c, d] = op;
    check(typeof id === "string" && id.length > 0 && id.length <= 242, where);
    switch (type) {
      case "text":
        check(op.length === 3 && content(a), where);
        break;
      case "move":
        check(op.length === 4 && coord(a) && coord(b), where);
        break;
      case "insert":
        check(op.length === 4 && name(a) && content(b), where);
        break;
      case "add":
        check(op.length === 6 && name(id) && content(a), where);
        rule(b, c, d);
        break;
      case "place":
        check(op.length === 5, where);
        rule(a, b, c);
        break;
      default:
        throw new Error(where);
    }
  }
}

// 固定した箱は動かさない。指定した軸上の間隔を保ったまま、直交方向の最も近い空きに置く。
function avoid(box: Box, placed: Box[], horizontal: boolean) {
  const [u, v, w, h]: ("x" | "y" | "width" | "height")[] = horizontal
    ? ["x", "y", "width", "height"]
    : ["y", "x", "height", "width"];
  const blocked = placed
    .filter((b) => box[u] < b[u] + b[w] + 12 && box[u] + box[w] + 12 > b[u])
    .map((b) => [b[v] - box[h] - 12, b[v] + b[h] + 12])
    .sort((a, b) => a[0] - b[0]);
  let start = Infinity,
    end = -Infinity;
  for (const [lo, hi] of blocked) {
    if (lo >= end) {
      if (start < box[v] && box[v] < end) break;
      start = lo;
    }
    end = Math.max(end, hi);
  }
  if (start < box[v] && box[v] < end) box[v] = box[v] - start < end - box[v] ? start : end;
}

function position(nodes: Map<string, LayoutBox>) {
  const pending = new Set([...nodes.values()].filter((b) => !b.pinned && (b.rule || b.between)));
  const placed = [...nodes.values()].filter((b) => !pending.has(b));
  const visiting = new Set<string>();
  const visit = (id: string): LayoutBox => {
    const b = nodes.get(id);
    check(b, id + ": 配置の参照先がありません");
    check(!visiting.has(id), id + ": 配置が循環しています");
    if (!pending.has(b)) return b;
    visiting.add(id);
    let horizontal;
    if (b.between) {
      const [[ax, ay], [bx, by]] = b.between.map((k) => center(visit(k)));
      horizontal = Math.abs(ax - bx) >= Math.abs(ay - by);
      b.x = (ax + bx - b.width) / 2;
      b.y = (ay + by - b.height) / 2;
    } else {
      const { direction, target, gap } = b.rule!;
      const a = visit(target);
      horizontal = direction.endsWith("-of");
      b.x = a.x + (a.width - b.width) / 2;
      b.y = a.y + (a.height - b.height) / 2;
      if (direction === "right-of") b.x = a.x + a.width + gap;
      if (direction === "left-of") b.x = a.x - b.width - gap;
      if (direction === "below") b.y = a.y + a.height + gap;
      if (direction === "above") b.y = a.y - b.height - gap;
    }
    avoid(b, placed, horizontal);
    visiting.delete(id);
    pending.delete(b);
    placed.push(b);
    return b;
  };
  for (const b of [...pending].sort((a, b) => (a.id < b.id ? -1 : 1))) visit(b.id);
}

export function routeBoxes(a: Box, b: Box, via: Point[] = []): Point[] {
  const port = (box: Box, target: Point): Point => {
    const [x, y] = center(box);
    const dx = target[0] - x,
      dy = target[1] - y;
    const scale = Math.max(Math.abs(dx) / (box.width / 2 + 6), Math.abs(dy) / (box.height / 2 + 6));
    check(scale > 1, box.id + ": 接続先または中継点が箱の中にあります");
    return [x + dx / scale, y + dy / scale];
  };
  return [port(a, via[0] ?? center(b)), ...via, port(b, via.at(-1) ?? center(a))];
}

export function plan(boxes: LayoutBox[], links: Edge[], ops: readonly Operation[]) {
  check(boxes.length + links.length <= 500, "箱と辺は合計500個までです");
  const nodes = new Map(boxes.map((b) => [b.id, { ...b }]));
  const edges = new Map(links.map((e) => [e.id, { ...e }]));
  check(
    nodes.size === boxes.length && edges.size === links.length,
    "箱または辺の ID が重複しています",
  );
  const texts = new Map<string, string>(),
    warnings = [];
  const add = (id: string, text: string, extra: Pick<LayoutBox, "rule" | "between">) => {
    check(!nodes.has(id) && !edges.has(id), id + ": ID が重複しています");
    nodes.set(id, { id, x: 0, y: 0, width: 168, height: 56, added: true, ...extra });
    texts.set(id, text);
  };
  for (const [type, id, a, b, c, d] of ops) {
    if (type === "text") texts.set(id, a);
    if (type === "add") add(id, a, { rule: rule(b, c, d) });
    if (type === "move" || type === "place") {
      const node = nodes.get(id);
      check(node, id + ": 対象の箱がありません");
      if (type === "move") {
        if (a === 0 && b === 0) continue;
        position(nodes);
        node.x += a;
        node.y += b;
        node.pinned = true;
      } else {
        delete node.between;
        node.rule = rule(a, b, c);
        node.pinned = false;
      }
    }
    if (type === "insert") {
      const edge = edges.get(id);
      check(edge && !edge.original, id + ": 分割する既存の辺を指定してください");
      add(a, b, { between: [edge.from, edge.to] });
      edges.delete(id);
      for (const [from, to] of [
        [edge.from, a],
        [a, edge.to],
      ]) {
        const key = from + "->" + to;
        check(!edges.has(key), key + ": 辺が重複しています");
        edges.set(key, { id: key, from, to, original: id });
      }
    }
  }
  check(nodes.size + edges.size <= 500, "箱と辺は合計500個までです");
  position(nodes);
  const moved = new Set<string>();
  for (const b of nodes.values()) {
    check(
      coord(b.x) &&
        coord(b.y) &&
        b.width > 0 &&
        b.height > 0 &&
        b.width <= 10000 &&
        b.height <= 10000,
      b.id + ": 座標または寸法が範囲外です",
    );
    const old = boxes.find((e) => e.id === b.id);
    if (!old || old.x !== b.x || old.y !== b.y) moved.add(b.id);
  }
  for (const e of edges.values()) {
    check(e.from !== e.to && nodes.has(e.from) && nodes.has(e.to), e.id + ": 接続先がありません");
    e.dirty = !!e.original || moved.has(e.from) || moved.has(e.to);
  }
  for (const id of moved) {
    const b = nodes.get(id)!;
    for (const a of nodes.values()) {
      if (a === b || (moved.has(a.id) && a.id < id)) continue;
      if (
        b.x < a.x + a.width &&
        a.x < b.x + b.width &&
        b.y < a.y + a.height &&
        a.y < b.y + b.height
      ) {
        warnings.push(id + ": " + a.id + " と重なります。指定された座標を保ちます");
      }
    }
  }
  return { nodes, edges, texts, moved, warnings };
}

export { coord as isCoordinate, name as isNodeId, content as isLabel };
