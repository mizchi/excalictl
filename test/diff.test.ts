import { expect, test } from "vite-plus/test";
import { diffScenes, mergeScenes } from "../src/merge.ts";
import { box, diagram, named } from "./diagram.ts";

test("時刻・版・乱数を無視し、中央揃えの改名と移動を合成する", () => {
  const base = diagram(),
    left = diagram(),
    right = diagram();
  Object.assign(left.elements[0], {
    updated: 2,
    version: 3,
    versionNonce: 2,
    index: "a1",
    seed: 10,
  });
  left.appState = { gridSize: 20, gridStep: 5, gridModeEnabled: false };
  expect(diffScenes(base, left)).toEqual([]);
  left.elements[0].x += 20;
  left.elements[1].x += 20;
  Object.assign(right.elements[1], { text: "変更", originalText: "変更", width: 60, x: 40 });
  expect(diffScenes(base, right)).toEqual([
    { id: "api.label", field: "text", before: "注文 API", after: "変更" },
  ]);
  const merged = mergeScenes(base, left, right);
  expect(merged.elements[1]).toMatchObject({
    x: 60,
    text: "変更",
    width: 60,
    originalText: "変更",
  });
  expect(merged.elements[0]).toEqual(left.elements[0]);
  expect(merged.elements[2].boundElements).toEqual(base.elements[2].boundElements);
  expect(base).toEqual(diagram());
  expect(right.elements[1].x).toBe(40);
});

test("左右揃えの位置と自動調整しない幅の変更を区別する", () => {
  for (const textAlign of ["left", "right"] as const) {
    const a = diagram(),
      b = diagram();
    a.elements[1].textAlign = textAlign;
    Object.assign(b.elements[1], { textAlign, width: 60, x: textAlign === "right" ? 30 : 50 });
    expect(diffScenes(a, b)).toEqual([{ id: "api.label", field: "width", before: 40, after: 60 }]);
  }
});

test("同じ属性の変更と削除の衝突を検出し、任意属性の削除は残す", () => {
  const base = diagram(),
    left = diagram(),
    right = diagram();
  left.elements[0].x = 23;
  right.elements[0].x = 24;
  expect(() => mergeScenes(base, left, right)).toThrow(/衝突 api.x/);
  right.elements[0].x = 23;
  delete left.elements[0].backgroundColor;
  expect(mergeScenes(base, left, right).elements[0]).not.toHaveProperty("backgroundColor");
  left.elements.shift();
  expect(() => mergeScenes(base, left, right)).toThrow(/衝突 api/);
  expect(() => mergeScenes(base, left, base)).toThrow(/削除と接続/);
  expect(() => mergeScenes(base, { ...base, elements: [] }, base)).toThrow(/全要素/);
  expect(() =>
    mergeScenes(
      base,
      { ...base, elements: [...base.elements, { ...base.elements[1], id: "double" }] },
      base,
    ),
  ).toThrow(/ラベルが重複/);
});

test("新規要素の前後関係を保ち、両側の並べ替えの衝突を拒否する", () => {
  const base = diagram(),
    left = diagram(),
    right = diagram();
  left.elements.splice(2, 0, ...named("q", "Q"));
  right.elements.push(box("tail"));
  const merged = mergeScenes(base, left, right);
  expect(merged.elements.map((e) => e.id)).toEqual([
    "api",
    "api.label",
    "q",
    "q.label",
    "db",
    "db.label",
    "api->db",
    "tail",
  ]);
  expect(diffScenes(base, left).map((c) => [c.id, c.field, c.before])).toEqual([
    ["q", "element", null],
    ["q.label", "element", null],
  ]);
  expect(mergeScenes(merged, base, merged).elements.map((e) => e.id)).toEqual(
    base.elements.map((e) => e.id),
  );
  const a = diagram(),
    b = diagram();
  a.elements.reverse();
  b.elements.push(b.elements.shift()!);
  expect(diffScenes(base, a)).toEqual([
    {
      id: "@canvas",
      field: "order",
      before: base.elements.map((e) => e.id),
      after: a.elements.map((e) => e.id),
    },
  ]);
  expect(() => mergeScenes(base, a, b)).toThrow(/重なり順/);
});

test("背景と画像の変更を報告し、画像データは差分に表示しない", () => {
  const base = diagram(),
    left = diagram(),
    right = diagram();
  left.appState.viewBackgroundColor = "#abc";
  right.appState.viewBackgroundColor = "#def";
  expect(() => mergeScenes(base, left, right)).toThrow(/@canvas.viewBackgroundColor/);
  left.files.icon = { id: "icon", mimeType: "image/png", created: 1, dataURL: "sample" };
  expect(diffScenes(base, left)).toEqual([
    { id: "@canvas", field: "viewBackgroundColor", before: null, after: "#abc" },
    { id: "icon", field: "image", before: null, after: "PNG" },
  ]);
});

test("折り返した表示文字と元テキストの変更を独立に報告する", () => {
  const base = diagram(),
    next = diagram();
  Object.assign(base.elements[1], { text: "注文\nAPI", autoResize: false });
  Object.assign(next.elements[1], {
    text: "更新\nAPI",
    autoResize: false,
    originalText: "更新 API",
    width: 60,
    x: 40,
  });
  const fields = diffScenes(base, next)
    .map((c) => c.field)
    .sort();
  expect(fields).toEqual(["originalText", "text", "width"]);
  base.files.logo = { id: "logo", mimeType: "image/png", created: 1, dataURL: "sample" };
  expect(diffScenes(base, next)).toContainEqual({
    id: "logo",
    field: "image",
    before: "PNG",
    after: null,
  });
});

test("既存シーンに矢印を追加・削除すると箱側の参照も更新する", () => {
  const base = diagram(),
    without = diagram();
  without.elements.pop();
  for (const box of [without.elements[0], without.elements[2]]) {
    box.boundElements = box.boundElements?.filter((ref) => ref.type !== "arrow");
  }
  expect(mergeScenes(base, base, without).elements[0].boundElements).toEqual([
    { id: "api.label", type: "text" },
  ]);
  expect(mergeScenes(without, without, base).elements[0].boundElements).toEqual(
    base.elements[0].boundElements,
  );
  const bad = diagram();
  bad.elements[0].x = 50001;
  expect(() => mergeScenes(base, base, bad)).toThrow(/座標/);
  expect(diffScenes(base, without).map((c) => c.field)).toEqual(["element"]);
});
