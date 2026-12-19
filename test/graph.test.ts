import { test, expect } from "vite-plus/test";
import { graphSource } from "../src/graph.ts";
import { diagram, box, named } from "./diagram.ts";

test("Mermaid と D2 の有向辺にキャプションを戻す", () => {
  const { elements } = diagram();
  expect(graphSource(elements, "mmd")).toBe(
    'flowchart TD\n  api["注文 API"]\n  db["DB"]\n  api --> db\n',
  );
  expect(graphSource(elements, "d2")).toBe(
    'direction: down\napi: "注文 API"\ndb: "DB"\napi -> db\n',
  );
  elements.push(...named("api->db.caption", "書込"));
  expect(graphSource(elements, "mmd")).toBe(
    'flowchart TD\n  api["注文 API"]\n  db["DB"]\n  api -->|書込| db\n',
  );
  expect(graphSource(elements, "d2")).toBe(
    'direction: down\napi: "注文 API"\ndb: "DB"\napi -> db: "書込"\n',
  );
});

test("箱・文字・辺を落としたり別の記法として解釈される入力は拒否する", () => {
  const { elements } = diagram();
  for (const source of [
    [],
    [box("a")],
    [...elements, { ...box("icon"), type: "image" as const }],
    named("End", "ok"),
    named("nested.a", "ok"),
    named("bad", 'a"b'),
    [{ ...box("a"), type: "image" as const }],
    elements.slice(1, 2),
    [...elements, elements[1]],
    [...elements, { ...elements[1], containerId: "absent" }],
    [...elements, { ...elements[1], containerId: null }],
  ])
    expect(() => graphSource(source, "mmd")).toThrow();
  for (const change of [
    { startBinding: null },
    { endBinding: null },
    { startArrowhead: "arrow" },
    { endArrowhead: null },
    { startBinding: { elementId: "none", gap: 0, focus: 0 } },
    { endBinding: { elementId: "none", gap: 0, focus: 0 } },
  ]) {
    const copy = diagram();
    Object.assign(copy.elements[4], change);
    expect(() => graphSource(copy.elements, "d2")).toThrow(/接続/);
  }
});
