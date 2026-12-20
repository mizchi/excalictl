import {
  defineDiagram,
  openEditor,
  searchLibrary,
  type Editor,
  type IconShape,
  type Operation,
  type VisualReport,
} from "excalictl";
import type { CliReport } from "excalictl/cli";

export function useLibrary(library: string) {
  const [{ ref }] = searchLibrary(library, "database");
  const db: IconShape = { type: "icon", id: "db", x: 0, y: 0, name: ref };
  // @ts-expect-error Library placements keep the item's own colors.
  const tinted: IconShape = { ...db, stroke: "#f00" };
  return [db, tinted];
}

export function readReport(report: CliReport) {
  const visual: VisualReport | undefined = report.visual;
  if (visual?.findings.length) return visual.findings[0].kind;
  if (!report.ok) return report.error.code;
  if (report.command === "icons") return report.icons;
  if (report.command === "validate") return report.quality.editable;
  if (report.command === "sync") return report.boxes.length;
  if (report.command === "diff") return report.changes.length;
  // @ts-expect-error A successful operation has no error.
  return report.error;
}

// @ts-expect-error Logos preserve their original colors.
export const tintedLogo: IconShape = {
  type: "icon",
  id: "db",
  name: "logos:redis",
  x: 0,
  y: 0,
  stroke: "#345",
};
// @ts-expect-error A move requires both offsets.
export const invalidMove: Operation = ["move", "api", 40];

// @ts-expect-error A placement requires a supported direction.
export const invalidDirection: Operation = ["place", "db", "rigth-of", "api", 80];

export async function change(source: string) {
  const ops = [
    ["move", "api", 40, 0],
    ["text", "db", "PostgreSQL"],
    ["insert", "api->db", "cache", "Redis"],
  ] satisfies readonly Operation[];

  const editor = await openEditor();
  try {
    const { svg } = await editor.patch(source, ops);
    return (await editor.lint(svg)).quality.text.retained;
  } finally {
    await editor.close();
  }
}

export async function verifyOptions(editor: Editor) {
  // @ts-expect-error import is only supported by convert and lint.
  await editor.patch("<svg/>", [], { profile: "import" });
  const result = await editor.patch("<svg/>", []);
  // @ts-expect-error Source-preserving patches return boxes instead of elements.
  return result.elements;
}

export async function verifyDiagram(editor: Editor, edited: string) {
  const nodes = {
    api: { label: "API", x: 100, y: 60 },
    db: { label: "DB", x: 500, y: 60 },
  };
  const diagram = defineDiagram({ nodes, edges: [["api", "db"]] });
  // @ts-expect-error Unknown endpoint.
  defineDiagram({ nodes, edges: [["api", "bd"]] });
  // @ts-expect-error Unknown node.
  diagram.move("aip", 10, 0);
  // @ts-expect-error The reverse edge was never declared.
  diagram.insert("db->api", "cache", "Redis");
  // @ts-expect-error Target must exist.
  diagram.add("log", "Log", "below", "missing", 40);
  // @ts-expect-error Empty edge list.
  defineDiagram({ nodes, edges: [] }).insert("api->db", "cache", "Redis");

  const { spec } = await diagram.sync(editor, edited);
  const restored = defineDiagram(spec);
  // @ts-expect-error GUI edits do not widen the node IDs.
  restored.text("unknown", "DB");
  // @ts-expect-error GUI edits do not widen the edge IDs.
  restored.insert("db->api", "cache", "Redis");
  const { json } = await restored.convert(editor);
  return editor.patch(json, [
    restored.move("api", 10, 0),
    restored.text("db", "SQL"),
    restored.insert("api->db", "cache", "Redis"),
  ]);
}

import { shapesToSvg, sceneToShapes, type Shape, type Scene } from "excalictl";
export function shapeSource(scene: Scene) {
  const shapes = [
    { type: "path", id: "s", d: "M0 0 Q50 50 100 0" },
  ] as const satisfies readonly Shape[];
  // @ts-expect-error A path requires its SVG commands.
  shapesToSvg([{ type: "path", id: "s" }]);
  // @ts-expect-error Points are coordinate pairs.
  shapesToSvg([{ type: "line", id: "p", points: [[0, 1, 2]] }]);
  shapesToSvg([
    // @ts-expect-error External URLs cannot be supplied as an image href.
    { type: "image", id: "i", x: 1, y: 2, width: 12, height: 12, href: "https://example.org/" },
  ]);
  return shapesToSvg([...sceneToShapes(scene).shapes, ...shapes]);
}

export const styledShapes = [
  {
    type: "ellipse",
    id: "orbit",
    x: 30,
    y: 40,
    width: 120,
    height: 60,
    rotation: -45,
    opacity: 40,
    strokeStyle: "dotted",
  },
  { type: "text", id: "caption", x: 90, y: 35, text: "Orbit", textAlign: "center" },
  // @ts-expect-error Individual paths don't support rotation.
  { type: "path", id: "p", d: "M0 0L10 10", rotation: 30 },
  {
    type: "line",
    id: "l",
    points: [
      [0, 0],
      [1, 1],
    ],
    // @ts-expect-error Only solid, dashed and dotted strokes are supported.
    strokeStyle: "double",
  },
] as const satisfies readonly Shape[];
