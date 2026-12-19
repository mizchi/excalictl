import { test, expect } from "vite-plus/test";
import { plan, routeBoxes, validateOps } from "../src/layout.ts";
import type { Operation } from "../src/types.ts";

const a = { id: "api", x: 10, y: 25, width: 120, height: 60 };
const b = { ...a, id: "db", x: 510 };
const edge = { id: "api->db", from: "api", to: "db" };

test("移動した箱を固定し、挿入した箱には元の接続とラベルを引き継ぐ", () => {
  const ops: Operation[] = [
    ["move", "api", 40, -10],
    ["text", "db", "PostgreSQL"],
    ["insert", "api->db", "cache", "Redis"],
  ];
  validateOps(ops);
  const result = plan([a, b], [edge], ops);
  expect(result.nodes.get("api")).toEqual({ ...a, x: 50, y: 15, pinned: true });
  expect(result.nodes.get("db")).toEqual(b);
  expect(result.nodes.get("cache")).toMatchObject({ x: 256, y: 22, width: 168, height: 56 });
  expect([...result.edges.values()]).toEqual([
    { id: "api->cache", from: "api", to: "cache", original: edge.id, dirty: true },
    { id: "cache->db", from: "cache", to: "db", original: edge.id, dirty: true },
  ]);
  expect(Object.fromEntries(result.texts)).toEqual({ db: "PostgreSQL", cache: "Redis" });
  expect(result.warnings).toEqual([]);
  expect(a.x).toBe(10);
});

test("指定した軸で間隔を保ち、固定した箱との重なりを避ける", () => {
  const obstacle = { ...b, x: 160 };
  const ops: Operation[] = [
    ["add", "q", "Queue", "right-of", "api", 30],
    ["place", "db", "below", "q", 18],
  ];
  validateOps(ops);
  const { nodes } = plan([a, obstacle], [], ops.slice(0, 1));
  expect(nodes.get("q")).toMatchObject({ x: 160, y: 97 });
  const placed = plan([a, b], [], ops);
  expect(placed.nodes.get("q")).toMatchObject({ x: 160, y: 27 });
  expect(placed.nodes.get("db")).toMatchObject({ x: 184, y: 101 });
  expect(() =>
    plan(
      [a, b],
      [],
      [
        ["place", "db", "above", "api", 8],
        ["place", "api", "left-of", "db", 1],
      ],
    ),
  ).toThrow(/循環/);
});

test("矢印の両端に6pxの余白を保ち、箱の中の通過点は拒否する", () => {
  expect(routeBoxes(a, b)).toEqual([
    [136, 55],
    [504, 55],
  ]);
  expect(
    routeBoxes(a, b, [
      [70, 200],
      [570, 200],
    ]),
  ).toEqual([
    [70, 91],
    [70, 200],
    [570, 200],
    [570, 91],
  ]);
  expect(() => routeBoxes(a, b, [[136, 55]])).toThrow(/api/);
});

test("不正な操作は配置前に拒否する", () => {
  for (const op of [
    null,
    [],
    ["move", "a", 0],
    ["move", "a", 0, Infinity],
    ["text", "", "x"],
    ["text", "a", " "],
    ["insert", "a", "?", "b"],
    ["add", "a", "b", "left-of", "c", -1],
    ["place", "a", "near", "b", 1],
    ["delete", "a"],
  ]) {
    expect(() => validateOps([op])).toThrow();
  }
  expect(plan([a, b], [edge], [["move", "api", 500, 0]]).warnings).toEqual([
    "api: db と重なります。指定された座標を保ちます",
  ]);
});

test("操作数・文字数・識別子・移動量の上限を含める", () => {
  const rename = ["text", "z".repeat(242), "字".repeat(2048)];
  validateOps(Array(250).fill(rename));
  validateOps([
    ["move", "x", -50000, 50000],
    ["place", "x", "above", "y", 0],
  ]);
  expect(() => validateOps(Array(251).fill(rename))).toThrow(/250/);
  expect(() => validateOps({})).toThrow(/配列/);
  for (const op of [
    ["move", 1, 0, 0],
    ["move", "x", 50001, 0],
    ["move", "x", 0, -50001],
    ["move", "x", "2", 0],
    ["text", "x", "a\nb"],
    ["text", "x", "\ud800"],
    ["text", "x", "a".repeat(2049)],
    ["text", "z".repeat(243), "a"],
    ["text", "x", null],
    ["add", "constructor", "ok", "right-of", "a", 3],
    ["add", "x", "", "above", "a", 4],
    ["insert", "a", "b", ""],
    ["place", "x", "below", "?", 2],
    ["place", "x", "above", "y", Infinity],
  ])
    expect(() => validateOps([op])).toThrow();
  for (const op of [
    rename,
    ["move", "x", 1, 1],
    ["insert", "a", "q", "Q"],
    ["add", "q", "Q", "below", "x", 0],
    ["place", "a", "left-of", "b", 0],
  ]) {
    validateOps([op]);
    expect(() => validateOps([[...op, 1]])).toThrow(/操作 1/);
  }
});

test("移動ゼロでは固定せず、再配置後に動かした箱だけ固定する", () => {
  const zero = plan([a, b], [edge], [["move", "api", 0, 0]]);
  expect(zero.nodes.get("api")).toEqual(a);
  expect(zero.edges.get(edge.id)?.dirty).toBe(false);
  expect(zero.moved.size).toBe(0);
  const moved = plan(
    [a, b],
    [edge],
    [
      ["place", "db", "left-of", "api", 12],
      ["move", "db", 0, -20],
      ["move", "api", 40, 0],
    ],
  );
  expect(moved.nodes.get("db")).toMatchObject({ x: -122, y: 5, pinned: true });
  expect(moved.edges.get(edge.id)?.dirty).toBe(true);
  expect(moved.warnings).toEqual([]);
});

test("上下の配置は横方向だけをずらし、余白の等しい空きでは右を選ぶ", () => {
  const below = { ...b, x: 10, y: 100 };
  const result = plan([a, below], [], [["add", "q", "Q", "below", "api", 15]]);
  expect(result.nodes.get("q")).toMatchObject({ x: 142, y: 100 });
  expect(result.warnings).toEqual([]);
  const above = plan([a], [], [["add", "q", "Q", "above", "api", 15]]);
  expect(above.nodes.get("q")).toMatchObject({ x: -14, y: -46 });
});

test("箱や辺を黙って上書きしたり、存在しない参照を作ったりしない", () => {
  expect(() => plan([a, a], [], [])).toThrow(/重複/);
  expect(() => plan([a, b], [edge, edge], [])).toThrow(/重複/);
  expect(() => plan([a], [edge], [])).toThrow(/接続先/);
  expect(() => plan([a], [{ ...edge, to: a.id }], [])).toThrow(/接続先/);
  for (const op of [
    ["move", "x", 0, 0],
    ["place", "api", "above", "x", 20],
    ["insert", "x", "q", "Q"],
    ["insert", edge.id, "db", "Q"],
    ["add", "api", "Q", "above", "db", 2],
    ["move", "api", 50000, 0],
  ] as const)
    expect(() => plan([a, b], [edge], [op])).toThrow();
  for (const [width, height] of [
    [0, 1],
    [1, 0],
    [10001, 1],
    [1, 10001],
  ])
    expect(() => plan([{ ...a, width, height }], [], [])).toThrow(/寸法/);
  const many = Array.from({ length: 500 }, (_, i) => ({ ...a, id: "n" + i }));
  expect(plan(many, [], []).nodes.size).toBe(500);
  expect(() => plan([...many, a], [], [])).toThrow(/500/);
  expect(() => plan(many, [], [["add", "q", "Q", "left-of", "n0", 0]])).toThrow(/500/);
});

test("宣言が逆でも複数の箱を ID 順に配置し、離れた障害物の手前で止める", () => {
  const far = { ...b, id: "far", x: 160, y: 450 };
  const wall = { ...b, x: 160 };
  const source = [a, far, wall];
  const ops: Operation[] = [
    ["add", "z", "Z", "right-of", "api", 30],
    ["add", "c", "C", "right-of", "api", 30],
  ];
  for (const seq of [ops, [...ops].reverse()]) {
    const { nodes } = plan(source, [], seq);
    expect(nodes.get("c")?.y).toBe(97);
    expect(nodes.get("z")?.y).toBe(-43);
  }
});

test("縦の辺を分割するときは中間の障害物を横に避ける", () => {
  const end = { ...b, x: 10, y: 505 };
  const block = { ...b, id: "block", x: 10, y: 265 };
  const { nodes, warnings } = plan([a, end, block], [edge], [["insert", edge.id, "q", "Queue"]]);
  expect(nodes.get("q")).toMatchObject({ x: 142, y: 267 });
  expect(warnings).toEqual([]);
});

test("同時に移動して重なる二つの箱は一度だけ警告する", () => {
  const result = plan(
    [a, b],
    [],
    [
      ["move", "db", -350, 0],
      ["move", "api", 150, 0],
    ],
  );
  expect(result.warnings).toEqual(["api: db と重なります。指定された座標を保ちます"]);
});

test("箱と辺の合計の上限は辺を分割した後にも適用する", () => {
  const boxes = Array.from({ length: 499 }, (_, i) => ({ ...a, id: "n" + i }));
  const first = { id: "n0->n1", from: "n0", to: "n1" };
  expect(plan(boxes, [first], []).edges.size).toBe(1);
  expect(() => plan(boxes, [first], [["insert", first.id, "new", "New"]])).toThrow(/500/);
  expect(() => plan(boxes, [first, first], [])).toThrow(/500/);
  expect(plan([{ ...a, width: 10000, height: 10000 }], [], []).nodes.get("api")?.height).toBe(
    10000,
  );
});

test("箱が接するだけなら重なりを警告しない", () => {
  for (const [dx, dy] of [
    [380, 0],
    [620, 0],
    [500, 60],
    [500, -60],
    [500, -100],
    [500, 100],
  ]) {
    const result = plan([a, b], [edge], [["move", "api", dx, dy]]);
    expect(result.warnings).toEqual([]);
    expect(result.edges.get(edge.id)?.dirty).toBe(true);
  }
  expect(plan([a, b], [edge], [["move", "db", 0, 5]]).edges.get(edge.id)?.dirty).toBe(true);
  expect(plan([a, b], [edge], [["insert", edge.id, "q", "Q"]]).nodes.get("q")?.added).toBe(true);
});

test("中継点が3個あれば最後の点から終点側の接続を決める", () => {
  expect(
    routeBoxes(a, b, [
      [70, 200],
      [300, 200],
      [300, 55],
    ]),
  ).toEqual([
    [70, 91],
    [70, 200],
    [300, 200],
    [300, 55],
    [504, 55],
  ]);
});
