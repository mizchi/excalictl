import type { Element, Scene } from "../src/types.ts";

export function box(id: string, x = 20): Element {
  return {
    id,
    type: "rectangle",
    x,
    y: 40,
    width: 100,
    height: 60,
    angle: 0,
    groupIds: [],
    locked: false,
    strokeColor: "#123",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeStyle: "solid",
    opacity: 100,
    strokeWidth: 1,
    roughness: 0,
    seed: 1,
    version: 1,
    versionNonce: 1,
    updated: 1,
  };
}

export function named(id: string, text: string, x = 20): Element[] {
  const shape = box(id, x);
  const title: Element = {
    ...box(id + ".label", x + 30),
    type: "text",
    text,
    originalText: text,
    containerId: id,
    y: 60,
    width: 40,
    height: 20,
    textAlign: "center",
    verticalAlign: "middle",
    fontFamily: 2,
    fontSize: 16,
    lineHeight: 1.25,
    autoResize: true,
  };
  shape.boundElements = [{ id: title.id, type: "text" }];
  return [shape, title];
}

export function diagram(): Scene {
  const [a, al] = named("api", "注文 API");
  const [b, bl] = named("db", "DB", 300);
  const arrow: Element = {
    ...box("api->db", 126),
    type: "arrow",
    y: 70,
    width: 168,
    height: 0,
    points: [
      [0, 0],
      [168, 0],
    ],
    startBinding: { elementId: a.id, gap: 6, focus: 0 },
    endBinding: { elementId: b.id, gap: 6, focus: 0 },
    endArrowhead: "arrow",
  };
  for (const element of [a, b]) element.boundElements?.push({ id: arrow.id, type: "arrow" });
  return {
    type: "excalidraw",
    version: 2,
    elements: [a, al, b, bl, arrow],
    appState: {},
    files: {},
  };
}
