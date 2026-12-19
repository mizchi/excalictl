import { expect, test } from "vite-plus/test";
import { normalizeBindings } from "../src/bindings.ts";
import { box, diagram, named } from "./diagram.ts";

test("SDK が末尾に置いたラベルを箱と同じグループに戻し、描画順と双方向の接続を保つ", () => {
  const [a, al, b, bl, arrow] = diagram().elements;
  const [c, cl] = named("queue", "Queue");
  a.groupIds = ["inner", "outer"];
  b.groupIds = ["outer"];
  al.id = a.boundElements![0].id = "sdk1";
  bl.id = b.boundElements![0].id = "sdk2";
  cl.id = c.boundElements![0].id = "sdk3";
  const input = [a, b, arrow, c, box("icon"), cl, bl, al];
  const indices = input.map((e, i) => (e.index = "a" + i));
  const { elements, adjustments } = normalizeBindings(input);
  expect(adjustments).toEqual([]);
  expect(elements.map((e) => e.index)).toEqual(indices);
  expect(elements.map((e) => e.id)).toEqual([
    "api",
    "api.label",
    "db",
    "db.label",
    "api->db",
    "queue",
    "icon",
    "queue.label",
  ]);
  for (const [id, groups] of [
    ["api", ["inner", "outer"]],
    ["db", ["outer"]],
    ["queue", []],
  ] as const) {
    expect(elements.find((e) => e.id === id + ".label")).toMatchObject({
      containerId: id,
      groupIds: groups,
    });
    expect(elements.find((e) => e.id === id)?.boundElements).toContainEqual({
      type: "text",
      id: id + ".label",
    });
  }
  expect(elements[0].boundElements).toContainEqual({ id: arrow.id, type: "arrow" });
});

test("箱の逆参照にラベルがなければ別の接続を上書きしない", () => {
  const { elements } = diagram();
  elements[0].boundElements = [{ type: "arrow", id: "api->db" }];
  expect(() => normalizeBindings(elements)).toThrow(/api.label: ラベルの接続/);
});

test("ひし形の外に出た接続位置だけを符号を保って補正し、矢印を特定できるようにする", () => {
  const { elements } = diagram();
  const [a, , b, , arrow] = elements;
  a.type = b.type = "diamond";
  const start = arrow.startBinding!,
    end = arrow.endBinding!;
  start.focus = -1.2;
  end.focus = 2;
  const { adjustments } = normalizeBindings(elements);
  expect([start.focus, end.focus]).toEqual([-1, 1]);
  expect(adjustments).toHaveLength(2);
  for (const warning of adjustments) expect(warning).toContain("api->db: ひし形");
  expect(normalizeBindings(elements).adjustments).toEqual([]);
  b.type = "rectangle";
  start.focus = 0.75;
  end.focus = 1.2;
  expect(normalizeBindings(elements).adjustments).toEqual([]);
  expect([start.focus, end.focus]).toEqual([0.75, 1.2]);
});
