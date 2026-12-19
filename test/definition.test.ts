import { test, expect } from "vite-plus/test";
import { defineDiagram, type DiagramSpec } from "../src/diagram.ts";
import type { Operation } from "../src/types.ts";

const api = { label: "A < B & C", x: 100, y: 60 };
const db = { label: "DB", x: 670, y: 60, fill: "#a5d8ff" };
const nodes = { api, db };

test("定義から compact 原稿と既存のパッチ操作を作る", () => {
  const d = defineDiagram({ nodes, edges: [["api", "db"]] });
  expect(d.compactSvg).toBe(`<svg xmlns="http://www.w3.org/2000/svg">
<text id="api" x="100" y="60">A &lt; B &amp; C</text>
<text id="db" x="670" y="60" fill="#a5d8ff">DB</text>
<path data-edge="api->db"/>
</svg>`);
  expect(d.move("api", 12, 34)).toEqual(["move", "api", 12, 34]);
  expect(d.text("db", "SQL")).toEqual(["text", "db", "SQL"]);
  expect(d.insert("api->db", "cache", "Redis")).toEqual(["insert", "api->db", "cache", "Redis"]);
  expect(d.add("log", "Log", "below", "api", 48)).toEqual([
    "add",
    "log",
    "Log",
    "below",
    "api",
    48,
  ]);
  expect(d.place("db", "right-of", "api", 30)).toEqual(["place", "db", "right-of", "api", 30]);
});

test("動的な定義でも不明な接続・自己参照・重複・ラベル ID の衝突を拒否する", () => {
  const invalid: [DiagramSpec, RegExp][] = [
    [{ nodes: {}, edges: [] }, /要素/],
    [{ nodes, edges: [["api", "absent"]] }, /api->absent.*接続先/],
    [{ nodes, edges: [["api", "api"]] }, /api->api.*接続先/],
    [
      {
        nodes,
        edges: [
          ["api", "db"],
          ["api", "db"],
        ],
      },
      /api->db.*重複/,
    ],
    [{ nodes: { api, "api.label": db }, edges: [] }, /api.*ID/],
    [{ nodes: { "bad id": api }, edges: [] }, /bad id.*ID/],
    [{ nodes: { api: { ...api, label: "" } }, edges: [] }, /api.*ラベル/],
    [{ nodes: { api: { ...api, x: Infinity } }, edges: [] }, /api.*座標/],
    [{ nodes: { api: { ...api, y: NaN } }, edges: [] }, /api.*座標/],
    [{ nodes: { api: { ...api, fill: "red" } }, edges: [] }, /api.*色/],
  ];
  for (const [spec, reason] of invalid) expect(() => defineDiagram(spec)).toThrow(reason);
});

test("余分な属性や接続先を黙って省略しない", () => {
  const wide = { ...api, width: 360 };
  expect(() => defineDiagram({ nodes: { wide }, edges: [] })).toThrow(/width/);
  const extra = { nodes, edges: [], notes: ["備考"] };
  expect(() => defineDiagram(extra)).toThrow(/diagram.*notes/);
  // @ts-expect-error The list of edges must be an array.
  expect(() => defineDiagram({ nodes, edges: "" })).toThrow(/edges/);
  // @ts-expect-error JSON のように型検査を経由しない入力でも、不正な辺を拒否する。
  expect(() => defineDiagram({ nodes, edges: [["api", "db", "extra"]] })).toThrow(/辺/);
  // @ts-expect-error Invalid endpoint type in untyped input.
  expect(() => defineDiagram({ nodes, edges: [["api", 123]] })).toThrow(/辺/);
});

test("変換の失敗を伝え、同期結果から移動・改名と警告を取り出せる", async () => {
  const d = defineDiagram({ nodes, edges: [["api", "db"]] });
  await expect(
    d.convert({
      async convert(source, options) {
        expect(source).toBe(d.compactSvg);
        expect(options?.profile).toBe("compact");
        throw new Error("読み戻しに失敗しました");
      },
    }),
  ).rejects.toThrow(/読み戻し/);

  const sync = (ops: Operation[]) =>
    d.sync(
      {
        async sync(source, edited, options) {
          expect(source).toBe(d.compactSvg);
          expect(edited).toBe("edited");
          expect(options?.profile).toBe("compact");
          return { svg: source, boxes: [], ops, warnings: ["経路変更"] };
        },
      },
      "edited",
    );
  const ops = [d.move("db", -10, 40), d.text("db", "SQL")];
  const result = await sync(ops);
  expect(result.spec.nodes.db).toEqual({ ...db, x: 660, y: 100, label: "SQL" });
  expect(result.ops).toEqual(ops);
  expect(result.warnings).toEqual(["経路変更"]);
  await expect(sync([["text", "missing", "missing"]])).rejects.toThrow(/原稿にない箱/);
  await expect(sync([d.place("db", "below", "api", 20)])).rejects.toThrow(/反映できない/);
});

test("箱とラベルの両方を要素数に含める", () => {
  const boxes = Object.fromEntries(Array.from({ length: 250 }, (_, i) => ["box" + i, api]));
  expect(() => defineDiagram({ nodes: boxes, edges: [] })).not.toThrow();
  expect(() => defineDiagram({ nodes: boxes, edges: [["box0", "box1"]] })).toThrow(/500/);
});
