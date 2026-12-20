import { expect, test } from "vite-plus/test";
import { parsePath, subpaths } from "../src/path.ts";

const parse = (d: string) => parsePath(d, "edge");

test("傾いた楕円の四分円、半径補正後の半周、負の向きで角度の境界をまたぐ弧の中点", () => {
  // 中心 (100, 80)、長軸ベクトル (40, 30)、短軸ベクトル (-15, 20) の楕円。
  const quarter = parse("M140 110 A50 25 36.86989764584402 0 1 85 100");
  expect(quarter).toHaveLength(9);
  expect(quarter[4][0]).toBeCloseTo(100 + 25 * Math.SQRT1_2);
  expect(quarter[4][1]).toBeCloseTo(80 + 50 * Math.SQRT1_2);
  const half = parse("M60 50 A10 5 0 0 1 140 110");
  expect(half[8][0]).toBeCloseTo(160);
  expect(half[8][1]).toBeCloseTo(60);
  const reverse = parse("M20 10 A50 50 0 0 0 20 90");
  expect(reverse).toHaveLength(11);
  expect(reverse[5][0]).toBeCloseTo(0);
  expect(reverse[5][1]).toBeCloseTo(50);
  expect(parse("M50 0 A50 50 0 0 0 0 -50")).toHaveLength(9);
  expect(parse("M5 6 a3 0 0 0 1 5 3")).toEqual([
    [5, 6],
    [10, 9],
  ]);
});

test("制御点が線分から 2px 以内でも両端を越える曲線や折り返しは残す", () => {
  for (const d of ["Q15 22 20 20", "C10 20 20 20 20 20", "Q15 25 20 30"])
    expect(parse("M10 20 " + d)).toHaveLength(2);
  for (const d of [
    "Q15 22.01 20 20",
    "Q9 20 20 20",
    "Q21 20 20 20",
    "C10 20 15 25 20 20",
    "Q11 20 10 20",
  ])
    expect(parse("M10 20 " + d)).toHaveLength(9);
  expect(parse("M10 20 Q15 30 20 20")[4]).toEqual([15, 25]);
});

test("符号、小数、指数と暗黙の線を解釈し、余分な命令や数値を読み飛ばさない", () => {
  expect(parse("M+.5,-.25 1.5e+1,3E-1 l2. -1.")).toEqual([
    [0.5, -0.25],
    [15, 0.3],
    [17, -0.7],
  ]);
  for (const d of ["L1 2L3 4", "M1 2M3 4", "M1 2F3 4", "M1 2L3 4!", "M1 2Z5", "M1 2"])
    expect(() => parse(d)).toThrow(/edge:/);
  expect(() => parse("M0 0" + "L1 2".repeat(256))).toThrow(/頂点数/);
  for (const flags of ["10 0", "01 0", "0 11", "0 01", "1 1.0"])
    expect(() => parse("M1 2 A5 5 0 " + flags + " 5 6")).toThrow(/フラグ/);
  expect(() => parse("M0 0 A1 -2 0 1 0 3 4")).toThrow(/半径/);
  expect(() => parse("M0 0 A1e-310 5 0 0 1 5 5")).toThrow(/半径が範囲外/);
});

test("相対移動後の座標、パス長、分割数、全頂点数の上限を区別する", () => {
  expect(parse("M1 -1l49999 -49999").at(-1)).toEqual([50000, -50000]);
  for (const d of ["M1 1l50000 0", "M1 -1l0 -50000"]) expect(() => parse(d)).toThrow(/座標/);
  const segment = "M0 0L1 2";
  const limit = segment.padEnd(50000);
  expect(parse(limit)).toHaveLength(2);
  expect(subpaths(limit, "p")[0].d).toBe(segment);
  expect(() => parse(limit + " ")).toThrow(/d が不正/);
  expect(() => subpaths(limit + " ", "p")).toThrow(/d が不正/);
  expect(subpaths(segment.repeat(500), "p")).toHaveLength(500);
  expect(() => subpaths(segment.repeat(501), "p")).toThrow(/分割数/);
  const many = ("M0 0" + "L1 2".repeat(249)).repeat(20);
  expect(subpaths(many, "p")).toHaveLength(20);
  expect(() => subpaths(many + "L4 6", "p")).toThrow(/頂点数/);
});
