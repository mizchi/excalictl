import { expect, test } from "vite-plus/test";
import { searchLibrary, readLibrary, libraryAsset } from "../src/library.ts";
import { box, named } from "./diagram.ts";
const libraryOf = (...libraryItems: unknown[]) =>
  JSON.stringify({ type: "excalidrawlib", version: 2, libraryItems });
const name = '注文 "API" & DB';
test("ID と名前を検索し、無名の素材にもコピーできる参照名を返す", () => {
  const library = libraryOf({ id: "pair", name, elements: [] }, { id: "solo", elements: [] });
  expect(searchLibrary(library, "api")).toEqual([{ id: "pair", name, ref: "lib:pair" }]);
  expect(searchLibrary(library, "SOLO")).toEqual([{ id: "solo", ref: "lib:solo" }]);
  expect(searchLibrary(library, "b").map((e) => e.id)).toEqual(["pair"]);
  expect(searchLibrary(library, "lib:solo").map((e) => e.id)).toEqual(["solo"]);
  const namespaced = libraryOf({ id: "x", name: "glib:widget", elements: [] });
  expect(searchLibrary(namespaced, "glib:widget").map((e) => e.id)).toEqual(["x"]);
  expect(searchLibrary(library)).toHaveLength(2);
  expect(() => searchLibrary('{"type":"excalidraw","version":2,"libraryItems":[]}')).toThrow(
    /excalidrawlib/,
  );
  expect(() => searchLibrary("null")).toThrow(/excalidrawlib/);
  expect(() =>
    searchLibrary(libraryOf({ id: "x", elements: [] }, { id: "x", elements: [] })),
  ).toThrow(/重複/);
});

test("UTF-8 の 2 MiB 境界と先頭の BOM を扱い、名前の途中の文字は保持する", () => {
  const source = libraryOf({ id: "a", name: "A\uFEFFB", elements: [] });
  expect(searchLibrary("\uFEFF" + source)[0].name).toBe("A\uFEFFB");
  const full = source.padEnd(2 * 1024 * 1024 - 2);
  expect(Buffer.byteLength(full)).toBe(2 * 1024 * 1024);
  expect(searchLibrary(full)[0].name).toBe("A\uFEFFB");
  expect(() => searchLibrary(full + " ")).toThrow(/2 MiB/);
});

test("矢印と手描きの線を同時に登録し、同じ情報の消失は 1 回警告する", () => {
  const stroke = {
    ...box("a"),
    type: "arrow",
    points: [
      [0, 0],
      [100, 60],
    ],
    lastCommittedPoint: [100, 60],
  };
  const free = { ...stroke, type: "freedraw", id: "f", simulatePressure: true, pressures: [] };
  const library = readLibrary(libraryOf({ id: "two", name: "二本線", elements: [stroke, free] }));
  const result = libraryAsset(library, "lib:二本線");
  expect(result.elements.map((e) => e.lastCommittedPoint)).toEqual([null, null]);
  expect(result.warnings).toHaveLength(1);
  const ready = readLibrary(
    libraryOf({ id: "ready", elements: [{ ...stroke, lastCommittedPoint: null }] }),
  );
  expect(libraryAsset(ready, "lib:ready").warnings).toEqual([]);
});

test("不正な要素と頂点を補正の対象から外す", () => {
  const get = (value: unknown) =>
    libraryAsset(readLibrary(libraryOf({ id: "a", elements: [value] })), "lib:a");
  for (const value of [null, 1, []]) expect(() => get(value)).toThrow(/要素が不正/);
  expect(() => get({ ...box("r"), lastCommittedPoint: [1, 2] })).toThrow(/lastCommittedPoint/);
  expect(() => get({ ...box("r"), rawText: null, originalText: null })).toThrow(/rawText/);
  const line = {
    ...box("l"),
    type: "line",
    points: [
      [0, 0],
      [1, 1],
    ],
  };
  for (const invalid of [{ points: [] }, { points: null }, { x: "10" }, { y: "10" }])
    expect(() => get({ ...line, ...invalid })).toThrow(/points または原点/);
  expect(() =>
    get({
      ...box("l"),
      type: "line",
      points: [
        [1, 2],
        ["3", 4],
      ],
    }),
  ).toThrow(/points/);
});

test("旧形式の点の原点を補正し、作図途中の情報の消失を警告する", () => {
  const line = {
    ...box("l", 10),
    type: "line",
    points: [
      [-2, 4],
      [98, 64],
    ],
    lastCommittedPoint: [1, 1],
  };
  const [rect, label] = named("box", "API");
  const entries = readLibrary(
    libraryOf({ id: "pair", elements: [line, rect, { ...label, rawText: "API" }] }),
  );
  const result = libraryAsset(entries, "lib:pair");
  expect(result.elements[0]).toMatchObject({
    x: 8,
    y: 44,
    points: [
      [0, 0],
      [100, 60],
    ],
    lastCommittedPoint: null,
  });
  expect(result.warnings.join()).toMatch(/lastCommittedPoint/);
  expect(result.elements[2]).not.toHaveProperty("rawText");
  const bad = readLibrary(
    libraryOf({ id: "pair", elements: [rect, { ...label, rawText: "different" }] }),
  );
  expect(() => libraryAsset(bad, "lib:pair")).toThrow(/rawText/);
});

test("ライブラリの不正な形式・参照と未対応の要素を SDK に渡さない", () => {
  expect(() => searchLibrary(libraryOf({ id: "", elements: [] }))).toThrow(/ID/);
  expect(() => searchLibrary(libraryOf({ id: "a", name: {}, elements: [] }))).toThrow(/素材名/);
  expect(() => searchLibrary(libraryOf({ id: "a" }))).toThrow(/elements/);
  for (const source of [
    libraryOf().replace('"version":2', '"version":1'),
    libraryOf().replace('"libraryItems":[]', '"libraryItems":{}'),
  ])
    expect(() => searchLibrary(source)).toThrow();
  const entries = readLibrary(
    libraryOf(
      { id: "id", name: "same", elements: [box("rect")] },
      { id: "other", name: "same", elements: [{ ...box("r"), link: "https://example.com" }] },
    ),
  );
  expect(() => libraryAsset(undefined, "lib:id")).toThrow(/--library/);
  expect(() => libraryAsset(entries, "lib:absent")).toThrow(/見つかりません/);
  expect(() => libraryAsset(entries, "lib:same")).toThrow(/ID/);
  expect(() => libraryAsset(entries, "lib:other")).toThrow(/link/);
  expect(libraryAsset(entries, "lib:id").elements[0].id).toBe("rect");
});
