import { readFileSync } from "node:fs";
import { openEditor, sceneToShapes, shapesToSvg, type Shape } from "excalictl";

const patterns = [
  ["decision", "分岐図", "条件で変わる処理", "箱を動かすと、接続した矢印も追従します。"],
  [
    "sequence",
    "シーケンス図",
    "やり取りの順序",
    "上から下へ時間が進みます。矢印は個別に動かせます。",
  ],
  ["sets", "集合図", "共通点と違い", "円の位置や不透明度で、重なりを調整できます。"],
  ["orbits", "軌道図", "軌道の傾きの違い", "楕円ごとに回転角を変えられます。"],
  [
    "series",
    "時系列グラフ",
    "推移と目標の比較",
    "実線は実績、破線は目標です。各線を別々に編集できます。",
  ],
  [
    "allocation",
    "ドーナツグラフ",
    "全体に占める割合",
    "割合を変えるときは、円弧と数値の両方を直します。",
  ],
  ["circuit", "チップと配線", "部品の入出力", "配線は線ごとに分かれていて、経路を変えられます。"],
  ["cards", "重ねたカード", "前後関係と重なり", "カードごとに位置と傾きを変えられます。"],
] as const;

// 図内のグループと矢印の接続を保ちながら、別の図と共有する ID を分ける。
function place(prefix: string, dx: number, dy: number) {
  const key = (id: string) => prefix + "." + id;
  function move(s: Shape): Shape {
    const id = key(s.id);
    if (s.type === "group") return { ...s, id, children: s.children.map(move) };
    if ("points" in s) {
      const points = s.points.map(([x, y]): [number, number] => [x + dx, y + dy]);
      if (s.type === "arrow" && s.edge)
        return { ...s, id, points, edge: [key(s.edge[0]), key(s.edge[1])] };
      return { ...s, id, points };
    }
    return { ...s, id, x: (s.x ?? 0) + dx, y: (s.y ?? 0) + dy };
  }
  return move;
}

function text(
  id: string,
  x: number,
  y: number,
  value: string,
  fontSize: number,
  fill: string,
): Shape {
  return { id, type: "text", x, y, text: value, fontSize, fill };
}

const shapes: Shape[] = [
  text("title", 0, 0, "作図パターン早見表", 34, "#142744"),
  text(
    "guide",
    0,
    53,
    "図を選んでコピーできます。個々の図形を編集するにはグループを解除します。",
    16,
    "#455872",
  ),
  text("brand", 878, 12, "excalictl", 19, "#4f46e5"),
];

const editor = await openEditor();
try {
  for (const [i, [id, name, use, note]] of patterns.entries()) {
    const file = new URL("./patterns/" + id + ".svg", import.meta.url);
    const result = await editor.convert(readFileSync(file, "utf8"));
    const { shapes: parts, warnings } = sceneToShapes(JSON.parse(result.json));
    for (const warning of [...result.warnings, ...warnings]) console.error(id, warning);
    const x = (i % 2) * 510,
      y = 111 + Math.floor(i / 2) * 350;
    const color = ["#4f46e5", "#087f72", "#b45309", "#344b79"][Math.floor(i / 2)];
    shapes.push(
      {
        id: id + ".rule",
        type: "line",
        points: [
          [x, y],
          [x + 464, y],
        ],
        stroke: "#d6dfeb",
        strokeWidth: 1.5,
      },
      {
        id: id + ".accent",
        type: "line",
        points: [
          [x, y],
          [x + 32, y],
        ],
        stroke: color,
        strokeWidth: 4,
      },
      text(id + ".number", x, y + 18, String(i + 1).padStart(2, "0"), 19, color),
      text(id + ".title", x + 44, y + 14, name, 23, "#142744"),
      {
        type: "text",
        id: id + ".use",
        x: x + 464,
        y: y + 19,
        text: use,
        fontSize: 16,
        textAlign: "right",
        fill: color,
      },
      { type: "group", id, children: parts.map(place(id, x + 32, y + 57)) },
      text(id + ".note", x, y + 302, note, 15, "#455872"),
    );
  }
  console.log(shapesToSvg(shapes));
} finally {
  await editor.close();
}
