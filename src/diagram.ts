import type { Direction, Editor, Operation } from "./types.ts";
import { isCoordinate, isNodeId, isLabel } from "./layout.ts";
import { check, checkKeys, isColor } from "./scene.ts";
import { escapeXml } from "./xml.ts";

export interface DiagramNode {
  label: string;
  /** 168 × 56 の箱の中心座標。 */
  x: number;
  y: number;
  fill?: string;
}

type Edges<Id extends string> = readonly (readonly [from: Id, to: Id])[];
type EdgeId<Pair> = Pair extends readonly [infer A extends string, infer B extends string]
  ? `${A}->${B}`
  : never;

export interface DiagramSpec<Id extends string = string, Links extends Edges<Id> = Edges<Id>> {
  nodes: Record<Id, DiagramNode>;
  edges: Links;
}

function compactSource(spec: DiagramSpec) {
  checkKeys(spec, "nodes edges", "diagram");
  const { nodes, edges } = spec;
  check(Array.isArray(edges), "edges は配列で指定してください");
  const entries = Object.entries(nodes);
  check(
    entries.length && entries.length * 2 + edges.length <= 500,
    "ラベルを含めて1〜500要素にしてください",
  );
  const lines = ['<svg xmlns="http://www.w3.org/2000/svg">'];
  for (const [id, node] of entries) {
    checkKeys(node, "label x y fill", id);
    const { label, x, y, fill } = node;
    check(
      isNodeId(id) && !Object.hasOwn(nodes, id + ".label"),
      id + ": 箱の ID が不正または重複しています",
    );
    check(
      isCoordinate(x) && isCoordinate(y) && isLabel(label),
      id + ": 座標またはラベルが不正です",
    );
    check(fill === undefined || isColor(fill), id + ": 色が不正です");
    const color = fill === undefined ? "" : ` fill="${fill}"`;
    lines.push(`<text id="${id}" x="${x}" y="${y}"${color}>${escapeXml(label)}</text>`);
  }
  const seen = new Set<string>();
  for (const edge of edges) {
    check(
      Array.isArray(edge) && edge.length === 2 && edge.every(isNodeId),
      "辺には2つの ID が必要です",
    );
    const [from, to] = edge;
    const id = `${from}->${to}`;
    check(
      from !== to && Object.hasOwn(nodes, from) && Object.hasOwn(nodes, to),
      id + ": 接続先が不正です",
    );
    check(!seen.has(id), id + ": 辺が重複しています");
    seen.add(id);
    lines.push(`<path data-edge="${id}"/>`);
  }
  return [...lines, "</svg>"].join("\n");
}

/** 定義時点の箱と有向辺の ID を補完する。Excalidraw には convert の svg または json を渡す。 */
export function defineDiagram<Id extends string, const Links extends Edges<NoInfer<Id>>>(
  input: DiagramSpec<Id, Links>,
) {
  const original = structuredClone(input);
  const compactSvg = compactSource(original);
  const options = { profile: "compact" } as const;
  return {
    compactSvg,
    move: (id: Id, dx: number, dy: number): Operation => ["move", id, dx, dy],
    text: (id: Id, label: string): Operation => ["text", id, label],
    insert: (edge: EdgeId<Links[number]>, id: string, label: string): Operation => [
      "insert",
      edge,
      id,
      label,
    ],
    add: (id: string, label: string, direction: Direction, target: Id, gap: number): Operation => [
      "add",
      id,
      label,
      direction,
      target,
      gap,
    ],
    place: (id: Id, direction: Direction, target: Id, gap: number): Operation => [
      "place",
      id,
      direction,
      target,
      gap,
    ],
    convert: (editor: Pick<Editor, "convert">) => editor.convert(compactSvg, options),
    async sync(editor: Pick<Editor, "sync">, edited: string) {
      // 既存の同期処理で再現できることを照合してから、元の定義のコピーへ反映する。
      const { ops, warnings } = await editor.sync(compactSvg, edited, options);
      const spec = structuredClone(original);
      const nodes: Record<string, DiagramNode> = spec.nodes;
      for (const [kind, id, value, dy] of ops) {
        check(Object.hasOwn(nodes, id), id + ": 原稿にない箱です");
        const node = nodes[id];
        if (kind === "move") {
          nodes[id] = { ...node, x: node.x + value, y: node.y + dy };
        } else if (kind === "text") nodes[id] = { ...node, label: value };
        else throw new Error(kind + ": 原稿に反映できない操作です");
      }
      return { spec, ops, warnings };
    },
  } as const;
}
