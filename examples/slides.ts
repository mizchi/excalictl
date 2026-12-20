// 注文画面の設計レビュー用の架空データ。各図を独立して使えるよう ID は図ごとに付ける。
import type { Shape } from "excalictl";

export interface Slide {
  id: string;
  pattern: string;
  heading: string;
  alt: string;
  body?: string[]; // 本文ありなら図を右半分に置く
  shapes: Shape[];
}
const ink = "#152842",
  muted = "#485d76",
  line = "#c4d1e2",
  mist = "#eff3f9";
const blue = "#194acb",
  pale = "#e5eeff",
  teal = "#007367",
  mint = "#def6ef";
const rust = "#a34415",
  sand = "#ffeddd",
  white = "#ffffff";
type Point = [number, number];
const text = (
  id: string,
  x: number,
  y: number,
  text: string,
  fontSize = 26,
  fill = ink,
  textAlign: "center" | "left" | "right" = "center",
): Shape => ({ type: "text", id, x, y, text, fontSize, fill, textAlign });
const rect = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  label?: string,
  color = ink,
  size = 26,
): Shape => ({
  type: "rectangle",
  id,
  x,
  y,
  width,
  height,
  fill,
  stroke: fill,
  strokeWidth: 1,
  ...(label && { label: { text: label, fontSize: size, fill: color } }),
});
const dot = (id: string, x: number, y: number, r: number, fill: string): Shape => ({
  type: "ellipse",
  id,
  x: x - r,
  y: y - r,
  width: r * 2,
  height: r * 2,
  fill,
  stroke: fill,
  strokeWidth: 1,
});
const path = (id: string, points: Point[], stroke = line, strokeWidth = 2): Shape => ({
  type: "line",
  id,
  points,
  stroke,
  strokeWidth,
});
const arrow = (id: string, points: Point[], stroke = ink, edge?: [string, string]): Shape => ({
  type: "arrow",
  id,
  points,
  stroke,
  strokeWidth: 3,
  ...(edge && { edge }),
});

const phases = [
  { name: "通信", ms: 90, color: muted },
  { name: "価格照会", ms: 480, color: blue },
  { name: "描画", ms: 150, color: teal },
];
const waterfall: Slide = {
  id: "waterfall",
  pattern: "処理時間の内訳",
  heading: "表示までの 720 ms のうち、価格照会に 480 ms かかる",
  alt: "処理時間の内訳。通信 90 ms、価格照会 480 ms、描画 150 ms の順に進む。",
  shapes: [
    ...[0, 90, 570, 720].flatMap((ms, i) => {
      const x = 156 + ms * 1.2;
      return [
        path("tick" + i, [
          [x, 62],
          [x, 401],
        ]),
        text("ms" + i, x, 10, ms + " ms", 24, muted),
      ];
    }),
    ...phases.flatMap(({ name, ms, color }, i) => {
      const x = 156 + phases.slice(0, i).reduce((sum, p) => sum + p.ms, 0) * 1.2;
      const y = 100 + 110 * i;
      return [
        text("name" + i, 0, y + 16, name, 28, ink, "left"),
        rect("span" + i, x, y, ms * 1.2, 62, color, ms + " ms", white, 24),
      ];
    }),
  ],
};
const bars: Slide = {
  id: "bars",
  pattern: "横棒グラフ",
  heading: "商品が増えるほど、価格の取得に時間がかかる",
  alt: "商品が 1 点なら 80 ms、2 点なら 160 ms、4 点なら 320 ms、6 点なら 480 ms。",
  body: [
    "カートの商品ごとに、価格 API を順番に呼んでいる。",
    "1 回に 80 ms かかると、6 点分の待ち時間は 480 ms になる。",
  ],
  shapes: [1, 2, 4, 6].flatMap((n, i) => {
    const y = i * 98;
    return [
      text("count" + n, 54, y + 10, n + " 点", 25, muted, "right"),
      rect("bar" + n, 84, y, 54 * n, 48, i === 3 ? blue : "#a3bbef"),
      text("value" + n, 100 + 54 * n, y + 10, 80 * n + " ms", 25, i === 3 ? blue : ink, "left"),
    ];
  }),
};
const matrix: Slide = {
  id: "matrix",
  pattern: "優先度マトリクス",
  heading: "効果が大きく、着手しやすい一括照会を先に試す",
  alt: "改善案の仮説。横軸は工数、縦軸は短縮効果。一括照会は工数が小さく、効果が大きい。",
  body: [
    "改善案ごとに、短縮できる時間と実装に必要な日数を見積もった。",
    "価格 API は複数の商品 ID を受け取れる。まずは呼び出し側を変える。",
  ],
  shapes: [
    rect("focus", 68, 50, 222, 154, pale),
    path("midX", [
      [290, 50],
      [290, 358],
    ]),
    path("midY", [
      [68, 204],
      [512, 204],
    ]),
    arrow(
      "effect",
      [
        [68, 358],
        [68, 39],
      ],
      muted,
    ),
    arrow(
      "cost",
      [
        [68, 358],
        [524, 358],
      ],
      muted,
    ),
    text("effectLabel", 12, 0, "短縮効果", 23, muted, "left"),
    text("costLabel", 514, 374, "工数", 23, muted, "right"),
    ...["一括照会", "先読み", "画像圧縮", "画面の再設計"].flatMap((label, i) => {
      const x = 180 + (i % 2) * 218,
        y = 99 + Math.floor(i / 2) * 148;
      return [
        dot("p" + i, x, y, i === 0 ? 13 : 9, i === 0 ? blue : muted),
        text("label" + i, x, y + 24, label, 24, i === 0 ? blue : ink),
      ];
    }),
  ],
};
const comparison: Slide = {
  id: "comparison",
  pattern: "変更前後の比較",
  heading: "商品ごとに送っていた 6 回の照会を、1 回にまとめる",
  alt: "変更前は商品ごとに 80 ms ずつ待つ。変更後は 6 商品をまとめて 100 ms で受け取る想定。",
  shapes: [
    text("before", 0, 0, "変更前", 26, muted, "left"),
    text("beforeTime", 1050, 0, "480 ms", 32, rust, "right"),
    ...Array.from({ length: 6 }, (_, i) =>
      rect("request" + i, i * 175, 64, 171, 78, sand, "商品 " + (i + 1), rust),
    ),
    text("after", 0, 215, "変更後", 26, muted, "left"),
    text("afterTime", 1050, 215, "100 ms", 32, blue, "right"),
    rect("batch", 0, 279, 215, 78, blue, "6 点を一括で", white, 25),
    path(
      "delta",
      [
        [220, 296],
        [220, 318],
        [1050, 318],
        [1050, 296],
      ],
      teal,
      3,
    ),
    text("saving", 640, 338, "380 ms 短縮", 28, teal),
  ],
};
const layers: Slide = {
  id: "layers",
  pattern: "レイヤー図",
  heading: "画面から呼ぶ API はそのまま使える",
  alt: "注文画面、注文 API、価格の取得処理、価格 API の 4 層のうち、取得処理だけを変更。",
  body: [
    "注文 API が受け取るリクエストと、画面に返すデータの形式は変えない。",
    "注文 API の内部で商品 ID を集め、価格 API を一度だけ呼ぶ。",
  ],
  shapes: ["注文画面", "注文 API の入出力", "価格の取得処理", "価格 API"].flatMap((label, i) => [
    rect("layer" + i, 0, i * 96, 472, 80, i === 2 ? blue : mist),
    text("order" + i, 28, i * 96 + 26, "0" + (i + 1), 23, i === 2 ? white : muted, "left"),
    text("name" + i, 96, i * 96 + 24, label, 26, i === 2 ? white : ink, "left"),
    ...(i === 2 ? [text("change", 442, i * 96 + 26, "変更", 23, white, "right")] : []),
  ]),
};
const sequence: Slide = {
  id: "sequence",
  pattern: "シーケンス図",
  heading: "注文 API が 6 件の価格を商品 ID で照合する",
  alt: "画面が注文 API にカートを送る。注文 API が 6 件を一括照会し、ID と価格を受け取り、画面に合計を返す。",
  shapes: [
    ...["注文画面", "注文 API", "価格 API"].flatMap((label, i) => {
      const x = 100 + 418 * i;
      return [
        path("axis" + i, [
          [x, 60],
          [x, 438],
        ]),
        rect(
          "actor" + i,
          x - 100,
          0,
          200,
          64,
          i === 1 ? blue : pale,
          label,
          i === 1 ? white : blue,
        ),
      ];
    }),
    ...["カートの内容", "商品 ID を 6 件", "ID と価格を 6 組", "明細と合計"].flatMap((label, i) => {
      const x = i === 0 || i === 3 ? 100 : 518,
        y = 144 + i * 90,
        forward = i < 2;
      return [
        arrow(
          "message" + i,
          [
            [forward ? x : x + 418, y],
            [forward ? x + 418 : x, y],
          ],
          forward ? blue : teal,
        ),
        text("caption" + i, x + 209, y - 43, label, 25, forward ? blue : teal),
      ];
    }),
  ],
};
const decision: Slide = {
  id: "decision",
  pattern: "分岐図（横型）",
  heading: "価格が 1 件でも欠けたら、注文の確定を止める",
  alt: "6 商品の価格がすべて揃えば合計を表示し、不足があれば再取得を案内する。",
  shapes: [
    rect("start", 0, 154, 206, 78, mist, "価格を受信"),
    {
      type: "diamond",
      id: "check",
      x: 326,
      y: 56,
      width: 314,
      height: 274,
      fill: pale,
      stroke: blue,
      strokeWidth: 3,
    },
    text("question", 483, 178, "6 件揃った？", 26, blue),
    rect("ok", 828, 12, 240, 86, mint, "合計を表示", teal),
    rect("retry", 828, 288, 240, 86, sand, "再取得を案内", rust),
    arrow(
      "enter",
      [
        [212, 193],
        [320, 193],
      ],
      ink,
      ["start", "check"],
    ),
    arrow(
      "yes",
      [
        [646, 193],
        [716, 193],
        [716, 55],
        [822, 55],
      ],
      teal,
      ["check", "ok"],
    ),
    arrow(
      "no",
      [
        [646, 193],
        [716, 193],
        [716, 331],
        [822, 331],
      ],
      rust,
      ["check", "retry"],
    ),
    text("positive", 662, 66, "はい", 24, teal),
    text("negative", 662, 294, "いいえ", 24, rust),
  ],
};
// 横長の図を半分の幅に収める。ノード ID と接続を変えず、問いの下で左右に分岐する。
export const compactDecision: Slide = {
  ...decision,
  id: "decision-split",
  pattern: "分岐図（縦型）",
  body: [
    "未取得の価格を 0 円と扱うと、表示した合計と請求額がずれてしまう。",
    "6 件揃ってから合計を表示する。",
  ],
  shapes: [
    rect("start", 160, 0, 208, 62, mist, "価格を受信"),
    {
      type: "diamond",
      id: "check",
      x: 135,
      y: 116,
      width: 258,
      height: 156,
      fill: pale,
      stroke: blue,
      strokeWidth: 3,
    },
    text("question", 264, 180, "6 件揃った？", 24, blue),
    rect("ok", 0, 324, 248, 70, mint, "合計を表示", teal),
    rect("retry", 280, 324, 248, 70, sand, "再取得を案内", rust),
    arrow(
      "enter",
      [
        [264, 68],
        [264, 110],
      ],
      ink,
      ["start", "check"],
    ),
    arrow(
      "yes",
      [
        [129, 194],
        [65, 194],
        [65, 318],
      ],
      teal,
      ["check", "ok"],
    ),
    arrow(
      "no",
      [
        [399, 194],
        [463, 194],
        [463, 318],
      ],
      rust,
      ["check", "retry"],
    ),
    text("positive", 112, 252, "はい", 24, teal),
    text("negative", 404, 252, "いいえ", 24, rust),
  ],
};
const gantt: Slide = {
  id: "gantt",
  pattern: "ガントチャート",
  heading: "実装と並行して、価格が欠けるケースをテストに加える",
  alt: "4 週間の計画。最初の 2 週で実装、2 週目にテストを準備、3 週目に試験公開、4 週目に全体公開を判断する。",
  shapes: [
    ...[1, 2, 3, 4].flatMap((week, i) => [
      text("week" + i, 315 + 210 * i, 0, "第 " + week + " 週", 25, muted),
      path("guide" + i, [
        [210 + i * 210, 52],
        [210 + i * 210, 398],
      ]),
    ]),
    path("last", [
      [1050, 52],
      [1050, 398],
    ]),
    ...["実装", "テスト準備", "試験公開", "公開判断"].flatMap((task, i) => {
      const x = 226 + 210 * i,
        y = 72 + 85 * i;
      return [
        text("task" + i, 0, y + 12, task, 26, ink, "left"),
        rect("work" + i, x, y, i === 0 ? 388 : 178, 54, [blue, blue, teal, ink][i]),
      ];
    }),
  ],
};
const waffle: Slide = {
  id: "waffle",
  pattern: "100 個の点で示す割合",
  heading: "まず利用者の 10% に新しい処理を適用する",
  alt: "100 人のうち 10 人が一括照会、90 人が従来の処理を使う想定。",
  body: [
    "利用者ごとにグループを固定し、同じ人が両方の処理を行き来しないようにする。",
    "両グループで、表示時間と価格の取得に失敗した割合を比較する。",
  ],
  shapes: [
    ...Array.from({ length: 100 }, (_, i) =>
      dot("user" + i, (i % 10) * 39, Math.floor(i / 10) * 37, 12, i < 10 ? blue : "#cad6e7"),
    ),
    dot("newKey", 0, 393, 10, blue),
    text("new", 22, 379, "新方式 10%", 24, blue, "left"),
    dot("oldKey", 210, 393, 10, "#cad6e7"),
    text("old", 232, 379, "従来 90%", 24, ink, "left"),
  ],
};
const trend: Slide = {
  id: "trend",
  pattern: "折れ線グラフ",
  heading: "一括照会では、6 点でも 400 ms 以内に表示できる",
  alt: "1 点から 6 点の表示時間。従来は 320 ms から 720 ms まで増え、一括照会は 320 ms から 340 ms に収まる。目標は 400 ms 以下。",
  shapes: [
    ...[300, 400, 500, 600, 700].flatMap((ms) => {
      const y = 380 - (ms - 300) * 0.78;
      return [
        path(
          "grid" + ms,
          [
            [120, y],
            [886, y],
          ],
          ms === 400 ? rust : line,
        ),
        text("tick" + ms, 100, y - 14, ms + " ms", 22, ms === 400 ? rust : muted, "right"),
      ];
    }),
    text("goal", 912, 287, "目標", 23, rust, "left"),
    ...Array.from({ length: 6 }, (_, i) =>
      text("count" + i, 120 + 150 * i, 411, i + 1 + " 点", 24, muted),
    ),
    ...[80, 4].flatMap((delta, i) => {
      const color = i ? blue : muted;
      const points: Point[] = Array.from({ length: 6 }, (_, n) => [
        120 + 150 * n,
        380 - (20 + n * delta) * 0.78,
      ]);
      return [
        path("series" + i, points, color, 5),
        ...points.map(([x, y], k) => dot("sample" + i + "." + k, x, y, 7, color)),
        text(
          "label" + i,
          912,
          points[5][1] - 14,
          i ? "一括 340 ms" : "従来 720 ms",
          24,
          color,
          "left",
        ),
      ];
    }),
  ],
};
const table: Slide = {
  id: "table",
  pattern: "判定表",
  heading: "表示時間と失敗率が基準を満たしたら、全員に公開する",
  alt: "表示時間は 400 ms 以下が条件で結果は 340 ms。価格の取得失敗率は 0.1% 以下が条件で結果は 0.04%。どちらも達成。",
  shapes: [
    rect("head", 0, 0, 1060, 82, ink),
    rect("results", 570, 82, 245, 224, pale),
    path("divider", [
      [0, 194],
      [1060, 194],
    ]),
    path("base", [
      [0, 306],
      [1060, 306],
    ]),
    ...[
      ["項目", "公開条件", "試験結果", "判定"],
      ["6 点の表示時間", "400 ms 以下", "340 ms", "達成"],
      ["価格の取得失敗率", "0.1% 以下", "0.04%", "達成"],
    ].flatMap((row, r) =>
      row.map((s, c) =>
        text(
          "cell" + r + "." + c,
          [30, 441, 692, 930][c],
          [27, 122, 235][r],
          s,
          r ? 28 : 25,
          r ? [ink, ink, blue, teal][c] : white,
          c ? "center" : "left",
        ),
      ),
    ),
  ],
};
const cycle: Slide = {
  id: "cycle",
  pattern: "循環図",
  heading: "次は、描画にかかる 150 ms を調べる",
  alt: "計測、仮説、変更、検証の順で繰り返す。次の対象は描画処理。",
  body: [
    "価格照会は 480 ms から 100 ms に短くなった。残りは通信が 90 ms、描画が 150 ms。",
    "次の計測では、画面のどの部分を描くのに時間がかかるかを確かめる。",
  ],
  shapes: [
    ...["計測", "仮説", "変更", "検証"].map((label, i) =>
      rect(
        "step" + i,
        [178, 354, 178, 2][i],
        [0, 160, 320, 160][i],
        140,
        70,
        i ? mist : blue,
        label,
        i ? ink : white,
      ),
    ),
    ...(
      [
        [
          [325, 35],
          [424, 35],
          [424, 152],
        ],
        [
          [424, 238],
          [424, 355],
          [325, 355],
        ],
        [
          [171, 355],
          [72, 355],
          [72, 238],
        ],
        [
          [72, 152],
          [72, 35],
          [171, 35],
        ],
      ] as Point[][]
    ).map((points, i) => arrow("next" + i, points, blue, ["step" + i, "step" + ((i + 1) % 4)])),
    text("subject", 248, 153, "描画", 25, muted),
    text("time", 248, 192, "150 ms", 32, blue),
  ],
};

export const slides: Slide[] = [
  waterfall,
  bars,
  matrix,
  comparison,
  layers,
  sequence,
  decision,
  gantt,
  waffle,
  trend,
  table,
  cycle,
];
