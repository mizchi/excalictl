import type { Scene, Element, Change } from "./types.ts";
import { isDeepStrictEqual as same } from "node:util";
import { check, checkScene } from "./scene.ts";

// 意味上の属性だけを比較する。文字の x は揃え位置に変換し、改名と移動を独立させる。
const volatile = ["seed", "updated", "version", "versionNonce", "index", "boundElements"];
const align = (e: Element) =>
  e.type === "text" ? e.width * { left: 0, center: 0.5, right: 1 }[e.textAlign!] : 0;
function fields(element: Element | undefined) {
  if (!element) return;
  const e = { ...element };
  for (const key of volatile) delete e[key];
  if (e.type === "text") e.x += align(e);
  return e;
}
const index = (scene: Scene) => new Map(scene.elements.map((e) => [e.id, e]));
const union = (...maps: Map<string, Element>[]) => new Set(maps.flatMap((m) => [...m.keys()]));
const keys = (...objects: object[]) => new Set(objects.flatMap((o) => Object.keys(o)));
const order = (scene: Scene, ids: { has(id: string): boolean }) =>
  scene.elements.map((e) => e.id).filter((id) => ids.has(id));
// SDK が SVG の再読込時だけ補う既定のグリッド値をそろえる。
const canvas = (scene: Scene): Scene["appState"] => ({
  gridSize: 20,
  gridStep: 5,
  gridModeEnabled: false,
  ...scene.appState,
});

export function diffScenes(base: Scene, next: Scene): Change[] {
  const changes: Change[] = [];
  const add = (id: string, field: string, before: unknown, after: unknown) => {
    if (!same(before, after))
      changes.push({ id, field, before: before ?? null, after: after ?? null });
  };
  const compare = (id: string, l: Record<string, unknown>, r: Record<string, unknown>) => {
    for (const key of keys(l, r)) add(id, key, l[key], r[key]);
  };
  const a = index(base),
    b = index(next);
  for (const id of union(a, b)) {
    const l = fields(a.get(id)),
      r = fields(b.get(id));
    if (!l || !r) {
      add(id, "element", l, r);
      continue;
    }
    if (l.type === "text" && r.type === "text" && l.text !== r.text) {
      if (l.autoResize && r.autoResize) {
        Reflect.deleteProperty(l, "width");
        Reflect.deleteProperty(r, "width");
      }
      if (l.originalText === l.text && r.originalText === r.text) {
        delete l.originalText;
        delete r.originalText;
      }
    }
    compare(id, l, r);
  }
  compare("@canvas", canvas(base), canvas(next));
  const common = new Set([...a.keys()].filter((id) => b.has(id)));
  add("@canvas", "order", order(base, common), order(next, common));
  for (const id of keys(base.files, next.files)) {
    if (!same(base.files[id], next.files[id])) {
      changes.push({
        id,
        field: "image",
        before: base.files[id] ? "PNG" : null,
        after: next.files[id] ? "PNG" : null,
      });
    }
  }
  return changes;
}

function choose<T>(key: string, base: T, left: T, right: T): T {
  if (same(left, right) || same(base, right)) return left;
  if (same(base, left)) return right;
  throw new Error("衝突 " + key);
}

function mergeFields<T>(
  id: string,
  base: Record<string, T>,
  left: Record<string, T>,
  right: Record<string, T>,
) {
  const result: Record<string, T> = {};
  for (const k of keys(base, left, right)) {
    const v = choose(id + "." + k, base[k], left[k], right[k]);
    if (v !== undefined) result[k] = v;
  }
  return result;
}

export function mergeScenes(base: Scene, left: Scene, right: Scene): Scene {
  const a = index(base),
    b = index(left),
    c = index(right);
  const merged = new Map<string, Element>();
  for (const id of union(a, b, c)) {
    const original = a.get(id),
      human = b.get(id),
      ai = c.get(id);
    if (!original || !human || !ai) {
      if (choose(id, fields(original), fields(human), fields(ai)))
        merged.set(id, structuredClone((human ?? ai)!));
      continue;
    }
    const attrs = mergeFields(id, fields(original)!, fields(human)!, fields(ai)!) as Element;
    attrs.x -= align(attrs);
    // 片側で消えた任意属性を、元要素のコピーから戻さない。
    for (const k of volatile) if (k in human) attrs[k] = human[k];
    merged.set(id, attrs);
  }
  check(merged.size, "全要素の削除は未対応です");
  const existing = new Set([...merged.keys()].filter((id) => a.has(id)));
  const ids = choose(
    "重なり順",
    order(base, existing),
    order(left, existing),
    order(right, existing),
  );
  // 新規要素は各原稿で直後にあった要素の前へ挿入する。
  for (const s of [left, right]) {
    let next = ids.length;
    for (const id of order(s, merged).reverse()) {
      if (ids.includes(id)) next = ids.indexOf(id);
      else ids.splice(next, 0, id);
    }
  }
  const elements = ids.map((id) => merged.get(id)!);
  const refs = new Map<string, NonNullable<Element["boundElements"]>>();
  for (const e of elements) {
    for (const id of new Set([e.containerId, e.startBinding?.elementId, e.endBinding?.elementId])) {
      if (!id) continue;
      check(merged.has(id), "衝突 " + id + " は削除と接続が競合しています");
      if (!refs.has(id)) refs.set(id, []);
      refs.get(id)!.push({ id: e.id, type: e.type });
    }
  }
  const ordered = [left, right].find((s) => same(order(s, merged), ids));
  const positions = ordered && index(ordered);
  for (const e of elements) {
    e.index = positions?.get(e.id)?.index ?? null;
    const list = refs.get(e.id) ?? [];
    check(
      list.filter((r) => r.type === "text").length <= 1,
      "衝突 " + e.id + " のラベルが重複しています",
    );
    if (list.length || e.boundElements) e.boundElements = list;
  }
  const scene = {
    ...left,
    elements,
    appState: mergeFields("@canvas", canvas(base), canvas(left), canvas(right)),
    files: mergeFields("@files", base.files, left.files, right.files),
  };
  checkScene(scene);
  return scene;
}
