import type { Element, Rename, SceneSdk, Scene, Operation, Item, Point } from "./types.ts";
import { requireValue as check, box, label, line } from "./drawing.ts";
import { plan, routeBoxes } from "./layout.ts";

export function rename(elements: Element[], change: Rename, sdk: SceneSdk) {
  const { id, text } = change;
  const index = elements.findIndex(
    (e) => e.type === "text" && (e.id === id || e.containerId === id),
  );
  if (index < 0) throw new Error(id + ": 編集対象の文字がありません");
  const old = elements[index];
  check(old.text && old.textAlign, id + ": 文字または揃え位置がありません");
  const box = elements.find((e) => e.id === old.containerId);
  if (
    old.locked ||
    box?.locked ||
    old.angle ||
    box?.angle ||
    !old.autoResize ||
    old.text.includes("\n")
  ) {
    throw new Error(id + ": ロック、回転、折り返しのある文字は GUI で編集してください");
  }
  const [sample] = sdk.convertToExcalidrawElements([
    { type: "text", x: 0, y: 0, text, fontFamily: old.fontFamily, fontSize: old.fontSize },
  ]);
  if (box && (sample.width > box.width - 10 || sample.height > box.height - 10)) {
    throw new Error(id + ": 文字が箱に収まりません");
  }
  const offset = { left: 0, center: 0.5, right: 1 }[old.textAlign];
  elements[index] = sdk.newElementWith(old, {
    text,
    originalText: text,
    width: sample.width,
    x: old.x + offset * (old.width - sample.width),
  });
}

// SDK で追加分と変更する辺だけを組み立て、既存シーンのスタイルと編集履歴を残す。
export function patchScene(
  { scene, ops }: { scene: Scene; ops: readonly Operation[] },
  sdk: SceneSdk,
) {
  const { elements } = scene;
  const old = new Map(elements.map((e) => [e.id, e]));
  const boxes = elements.filter((e) => ["rectangle", "ellipse", "diamond"].includes(e.type));
  const links = elements
    .filter((e) => e.type === "arrow" && e.startBinding && e.endBinding)
    .map((e) => ({ id: e.id, from: e.startBinding!.elementId, to: e.endBinding!.elementId }));
  const { nodes, edges, texts, moved, warnings } = plan(boxes, links, ops);
  const changed = new Map<string, Partial<Element>>(),
    deleted = new Set<string>(),
    extra: Element[] = [];
  function editable(e: Element | undefined): asserts e is Element {
    check(e, "接続された図形がありません");
    check(
      !e.locked && !e.angle && !e.groupIds.length,
      e.id + ": ロック・回転・グループは GUI で編集してください",
    );
  }
  for (const id of moved) {
    const b = nodes.get(id)!;
    if (b.added) {
      check(!old.has(id) && !old.has(id + ".label"), id + ": ID が重複しています");
      continue;
    }
    const before = old.get(id);
    editable(before);
    changed.set(id, { x: b.x, y: b.y });
    for (const ref of before.boundElements ?? []) {
      const related = old.get(ref.id);
      editable(related);
      if (related.type === "text") {
        changed.set(ref.id, { x: related.x + b.x - before.x, y: related.y + b.y - before.y });
      } else
        check(
          links.some((l) => l.id === ref.id),
          ref.id + ": 片側だけが接続された矢印です",
        );
    }
  }

  const routes: Item[] = [],
    endpoints = new Set<string>();
  for (const edge of edges.values()) {
    if (!edge.dirty) continue;
    const arrow = old.get(edge.original ?? edge.id);
    editable(arrow);
    check(arrow.points, arrow.id + ": 接続の頂点がありません");
    const a = nodes.get(edge.from)!,
      b = nodes.get(edge.to)!;
    for (const n of [a, b]) {
      if (!n.added) {
        const original = old.get(n.id);
        editable(original);
        check(original.type === "rectangle", n.id + ": 接続変更は長方形のみ対応しています");
      }
      endpoints.add(n.id);
    }
    if (edge.original) {
      check(!old.has(edge.id), edge.id + ": ID が重複しています");
      if (!deleted.has(arrow.id) && arrow.points.length > 2)
        warnings.push(arrow.id + ": 分割時に中継点を省略します");
      deleted.add(arrow.id);
    }
    const via = edge.original
      ? []
      : arrow.points.slice(1, -1).map(([x, y]): Point => [x + arrow.x, y + arrow.y]);
    routes.push(line(edge.id, routeBoxes(a, b, via), a.id, b.id));
  }
  const skeleton = [...nodes.values()]
    .filter((b) => b.added || endpoints.has(b.id))
    .map((b) => {
      const item = box(b.id, b.x, b.y, b.width, b.height);
      if (b.added) item.label = label(texts.get(b.id)!, 18);
      return item;
    });
  if (skeleton.length) {
    const fragment = sdk.convertToExcalidrawElements([...skeleton, ...routes], {
      regenerateIds: false,
    });
    for (const e of fragment) {
      if (e.type === "text") {
        e.id = e.containerId + ".label";
        const parent = fragment.find((b) => b.id === e.containerId);
        const ref = parent?.boundElements?.find((r) => r.type === "text");
        check(ref, e.id + ": ラベルの接続がありません");
        ref.id = e.id;
      }
    }
    for (const e of fragment) {
      if (e.type === "arrow") {
        // SDK は接続時に始点を少しずらす。絶対位置を保ったまま先頭を [0,0] に戻す。
        check(e.points, e.id + ": 接続の頂点がありません");
        const [dx, dy] = e.points[0];
        const x = e.x + dx,
          y = e.y + dy;
        const points: Point[] = e.points.map(([px, py]) => [px - dx, py - dy]);
        const span = (axis: 0 | 1) => {
          const values = points.map((p) => p[axis]);
          return Math.max(...values) - Math.min(...values);
        };
        const width = span(0),
          height = span(1);
        const { startBinding, endBinding } = e;
        const origin = edges.get(e.id)!.original;
        if (origin) {
          const template = old.get(origin)!;
          extra.push({
            ...template,
            id: e.id,
            x,
            y,
            width,
            height,
            points,
            startBinding,
            endBinding,
          });
        } else changed.set(e.id, { x, y, width, height, points, startBinding, endBinding });
      } else if (!old.has(e.id)) {
        const b = nodes.get(e.id);
        if (b)
          check(e.width === b.width && e.height === b.height, e.id + ": 文字が箱に収まりません");
        extra.push(e);
      } else if (deleted.size) {
        const refs = old.get(e.id)!.boundElements ?? [];
        const keep = refs.filter((r) => !deleted.has(r.id));
        const fresh = (e.boundElements ?? []).filter((r) => !old.has(r.id));
        if (keep.length !== refs.length || fresh.length)
          changed.set(e.id, { ...changed.get(e.id), boundElements: [...keep, ...fresh] });
      }
    }
  }
  scene.elements = elements
    .filter((e) => !deleted.has(e.id))
    .map((e) => (changed.has(e.id) ? sdk.newElementWith(e, changed.get(e.id)!) : e));
  for (const e of extra) {
    delete e.index;
    scene.elements.push(e);
  }
  for (const [id, text] of texts)
    if (!nodes.get(id)?.added) rename(scene.elements, { id, text }, sdk);
  return { scene, warnings };
}
