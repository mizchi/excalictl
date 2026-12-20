import { test, expect } from "vite-plus/test";
import { sceneToShapes, shapesToSvg, type Shape } from "../src/shapes.ts";
import { diagram, box } from "./diagram.ts";

const rect = { type: "rectangle", id: "a", x: 0, y: 0, width: 100, height: 60 } as const;
const label = { text: "API" };
const arrow = {
  type: "arrow",
  id: "a->b",
  points: [
    [105, 30],
    [145, 30],
  ],
} as const;

test("矢印がある場合だけマーカーを定義し、接続の両端とマーカーの ID を検査する", () => {
  const boxes = [rect, { ...rect, id: "b", x: 150 }];
  const marker = { ...rect, id: "excalictl-arrow" };
  const plain = shapesToSvg([marker]);
  expect(plain).not.toContain("<defs>");
  const svg = shapesToSvg([...boxes, { ...arrow, edge: ["a", "b"] }, { ...arrow, id: "free" }]);
  expect(svg.match(/<marker id="excalictl-arrow"/g)).toHaveLength(1);
  expect(svg.match(/marker-end="url\(#excalictl-arrow\)"/g)).toHaveLength(2);
  expect(svg).toContain('<polyline id="a-&gt;b" data-edge="a-&gt;b"');
  expect(() => shapesToSvg([marker, arrow])).toThrow(/マーカーと ID/);
  expect(() => shapesToSvg([{ ...rect, id: arrow.id }])).toThrow(/不正または重複/);
  expect(() => shapesToSvg([...boxes, { ...arrow, edge: ["a", "c"] }])).toThrow(/c: 矢印の接続先/);
  for (const edge of ["ab", ["a"], ["a", "b", "a"], ["a", "b->a"], ["", "b"]]) {
    // @ts-expect-error JavaScript から長さや型の違う接続情報を渡した場合も拒否する。
    expect(() => shapesToSvg([...boxes, { ...arrow, edge }])).toThrow(/始点と終点/);
  }
});

test("入れ子の上限まで SVG とシーンの両方向でグループを維持する", () => {
  const group = (id: string, children: Shape[]): Shape => ({ type: "group", id, children });
  const scene = diagram();
  const groups = Array.from({ length: 31 }, (_, i) => "g" + i);
  scene.elements = [{ ...box("a"), groupIds: groups }];
  const { shapes } = sceneToShapes(scene);
  expect(shapesToSvg(shapes).match(/data-group/g)).toHaveLength(31);
  expect(() => shapesToSvg([group("root", shapes)])).toThrow(/階層/);
  groups.push("root");
  expect(() => sceneToShapes(scene)).toThrow(/階層/);
  expect(() => shapesToSvg([rect, group("empty", [])])).toThrow(/空のグループ/);
});

test("ラベルと複合パスを展開した数で 500 要素の上限を判定する", () => {
  const boxes = Array.from({ length: 498 }, (_, i) => ({ ...rect, id: "r" + i }));
  expect(shapesToSvg([...boxes, rect, arrow])).toContain('id="a-&gt;b"');
  const node = { ...rect, label };
  const path = { type: "path", id: "p", d: "M0 0L1 1M3 3L4 4", fill: "transparent" } as const;
  for (const pair of [node, path]) {
    expect(shapesToSvg([...boxes, pair])).toContain("</svg>");
    expect(() => shapesToSvg([...boxes, arrow, pair])).toThrow(/上限/);
    expect(() => shapesToSvg([pair, ...boxes, arrow])).toThrow(/上限/);
  }
  expect(() => shapesToSvg([{ ...path, stroke: "transparent" }])).toThrow(/複合パス/);
  expect(() => shapesToSvg([{ ...node, id: "x".repeat(115) }])).toThrow(/ラベル ID/);
  expect(() => shapesToSvg([{ ...rect, id: "a.label" }, node])).toThrow(/ラベル ID/);
  const unknown = { ...label, position: "top" };
  expect(() => shapesToSvg([{ ...rect, label: unknown }])).toThrow(/position/);
});

test("線ごとの頂点数と閉じる辺を含む合計 5000 点を検査する", () => {
  const points = (n: number) => Array.from({ length: n }, (_, i): [number, number] => [i, i % 2]);
  for (const [type, limit] of [
    ["line", 256],
    ["polygon", 255],
    ["freedraw", 5000],
  ] as const) {
    expect(shapesToSvg([{ type, id: "p", points: points(limit) }])).toContain('id="p"');
    expect(() => shapesToSvg([{ type, id: "p", points: points(limit + 1) }])).toThrow(/p: 頂点数/);
  }
  const pen = { type: "freedraw", id: "pen", points: points(4995) } as const;
  const triangle = { type: "polygon", id: "tri", points: points(3) } as const;
  const path = { type: "path", id: "p", d: "M0 0L1 2" } as const;
  expect(shapesToSvg([pen, { ...triangle, type: "line" }, path])).not.toContain("data-pressures");
  expect(() => shapesToSvg([pen, triangle, path])).toThrow(/頂点数の上限/);
});

test("日本語を含む出力サイズを UTF-8 のバイト数で判定する", () => {
  const rows = Array.from({ length: 350 }, (_, i) => ({
    type: "text" as const,
    id: "t" + i,
    x: 0,
    y: i * 12,
    fontSize: 10,
    text: "図".repeat(2048),
  }));
  expect(() => shapesToSvg(rows)).toThrow(/2 MiB/);
});

test("座標が範囲内でも余白を加えた viewBox やパスの移動量が上限を超えれば拒否する", () => {
  expect(shapesToSvg([{ ...rect, x: 49900 }])).toContain('viewBox="49884 -16 132 92"');
  expect(() => shapesToSvg([{ ...rect, x: 49901 }])).toThrow(/座標が範囲外/);
  expect(() => shapesToSvg([{ ...rect, x: -50000 }])).toThrow(/viewBox が範囲外/);
  const path = { type: "path", id: "p", d: "M-10 -10L-5 -5Z", fill: "#abc" } as const;
  expect(shapesToSvg([path])).not.toContain("transform=");
  expect(shapesToSvg([{ ...path, y: 10 }])).toContain('transform="translate(0 10)"');
  expect(() => shapesToSvg([{ ...path, x: 50001 }])).toThrow(/p: 平行移動/);
});
