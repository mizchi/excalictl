import { expect, test } from "vite-plus/test";
import { shapesToSvg, sceneToShapes, type Shape } from "../src/shapes.ts";
import { parsePath, subpaths, hasCurve } from "../src/path.ts";
import { checkItems } from "../src/scene.ts";
import { diagram, box } from "./diagram.ts";

const parse = (d: string) => parsePath(d, "test");
const rect = { type: "rectangle", id: "a", x: 10, y: 12, width: 100, height: 60 } as const;
const pen = {
  type: "freedraw",
  id: "pen",
  points: [
    [10, 20],
    [30, 40],
    [60, 70],
  ],
  pressures: [0, 0.4, 1],
} as const;
const path = { type: "path", id: "curve", d: "M10 20q10 40 60 0" } as const;

test("SVG の相対移動、繰り返し、閉じる命令を解釈する", () => {
  expect(parse("m10,10 15,2h4v5H10V0l5,8L15,9z")).toEqual([
    [10, 10],
    [25, 12],
    [29, 12],
    [29, 17],
    [10, 17],
    [10, 0],
    [15, 8],
    [15, 9],
    [10, 10],
  ]);
  expect(parse("M0 0q10 20 20 0t20 0")).toEqual(parse("M0 0Q10 20 20 0Q30 -20 40 0"));
  expect(parse("M0 0c0 20 10 20 10 0s10 -20 10 0")).toEqual(
    parse("M0 0C0 20 10 20 10 0C10 -20 20 -20 20 0"),
  );
  expect(parse("M0 0Q10 10 20 0 L25 0 T40 0")).toEqual(parse("M0 0Q10 10 20 0 L25 0 Q25 0 40 0"));
  expect(parse("M0 0Q10 0 20 0 C30 0 40 0 50 0")).toEqual([
    [0, 0],
    [20, 0],
    [50, 0],
  ]);
  expect(parse(path.d)[4]).toEqual([30, 40]);
  expect(parse("M1e1 10 L30-1e1")).toEqual([
    [10, 10],
    [30, -10],
  ]);
});

test("楕円弧の向き、大弧、半径補正、回転と退化を区別する", () => {
  const upper = parse("M0 0A50 50 0 0 1 100 0");
  expect(upper).toHaveLength(17);
  expect(upper[8][0]).toBeCloseTo(50);
  expect(upper[8][1]).toBeCloseTo(-50);
  expect(parse("M0 0a5 5 0 0 0 100 0")[8][1]).toBeCloseTo(50);
  expect(parse("M0 0 A50 100 90 0 1 200 0")[8][1]).toBeCloseTo(-50);
  const small = parse("M0 0A50 50 0 0 1 50 50"),
    big = parse("M0 0A50 50 0 1 1 50 50");
  expect(small.length).toBe(9);
  expect(big.length).toBe(25);
  expect(small[4][0]).toBeCloseTo(35.355);
  expect(small[4][1]).toBeCloseTo(14.645);
  expect(big[12][0]).toBeCloseTo(85.355);
  expect(big[12][1]).toBeCloseTo(-35.355);
  expect(parse("M0 0A5 5 0 0 1 0 0A0 5 0 1 0 10 5")).toEqual([
    [0, 0],
    [10, 5],
  ]);
});

test("未対応の命令、壊れたパスや過剰な頂点を出力しない", () => {
  for (const d of [
    "",
    "L1 2",
    "M0 0",
    "M1 1Q4 5",
    "M0 0L3 4Z L0 0",
    "M0 0M1 1",
    "M0 0A4 5 0 1 2 5 6",
    "M0 0A-1 4 0 1 1 5 10",
    "M1 1l50000 0",
    'M0 0L2 3" onload="x',
    "M0 0" + "L1 2".repeat(256),
    "M0 0L1 2" + " ".repeat(50000),
  ])
    expect(() => shapesToSvg([{ ...path, d }])).toThrow();
  expect(parse("M0 0" + "L1 2".repeat(255))).toHaveLength(256);
});

test("通常 SVG にラベル、グループ、座標、筆圧、色を書き出す", () => {
  const svg = shapesToSvg([
    {
      type: "group",
      id: "g",
      children: [{ ...rect, label: { text: 'A < B & "C"', fontSize: 16, fill: "#123" } }],
    },
    pen,
    { ...path, x: 10, y: -20, stroke: "#123456", strokeWidth: 4 },
  ]);
  for (const token of [
    '<g id="g" data-group="true">',
    '<g data-node="a">',
    '<text id="a.label" x="60" y="47.6" text-anchor="middle" fill="#123"',
    'font-size="16">A &lt; B &amp; &quot;C&quot;</text>',
    'data-freedraw="pen" data-pressures="0 0.4 1" points="10,20 30,40 60,70"',
    '<path id="curve" stroke="#123456" stroke-width="4" fill="none" transform="translate(10 -20)" d="' +
      path.d +
      '"',
  ])
    expect(svg).toContain(token);
  expect(shapesToSvg([rect])).toContain('viewBox="-6 -4 132 92"');
  expect(shapesToSvg([{ ...rect, type: "ellipse" }])).toContain('cx="60" cy="42" rx="50" ry="30"');
  expect(shapesToSvg([{ ...rect, type: "diamond" }])).toContain(
    'points="60,12 110,42 60,72 10,42"',
  );
  expect(shapesToSvg([{ ...pen, type: "freedraw", pressures: undefined }])).toContain(
    'data-freedraw="simulate"',
  );
});

test("動的な形状も型、値域、接続、重複、未知の属性を検査する", () => {
  // @ts-expect-error 未対応の図形を JavaScript から受け取った場合の診断。
  expect(() => shapesToSvg([{ ...rect, type: "frame" }])).toThrow(/未対応の図形/);
  expect(() => shapesToSvg([{ ...rect, width: 0 }])).toThrow(/幅または高さ/);
  expect(() => shapesToSvg([{ ...rect, fill: "red" }])).toThrow(/塗りの色/);
  expect(() => shapesToSvg([{ ...rect, strokeWidth: 0 }])).toThrow(/線の色または幅/);
  expect(() => shapesToSvg([{ ...rect, label: { text: "x", fontSize: 0 } }])).toThrow(
    /フォントサイズ/,
  );
  expect(() => shapesToSvg([{ ...pen, pressures: [1] }])).toThrow(/筆圧/);
  for (const value of [
    [],
    [rect, rect],
    [{ ...rect, id: "bad id" }],
    [{ ...rect, id: "constructor" }],
    [{ ...rect, height: 10001 }],
    [{ ...rect, fill: "url(#a)" }],
    [{ ...rect, stroke: "red" }],
    [{ ...rect, x: NaN }],
    [{ ...rect, onload: "x" }],
    [{ ...rect, label: { text: "bad\nline" } }],
    [
      { ...rect, label: { text: "a" } },
      { ...rect, id: "a.label" },
    ],
    [{ ...path, x: Infinity }],
    [{ ...pen, pressures: [0, 0, 1.1] }],
    [{ ...pen, pressures: [], simulatePressure: false }],
    [{ type: "group", id: "g", children: [] }],
    [
      {
        type: "polygon",
        id: "p",
        points: [
          [0, 0],
          [1, 1],
        ],
      },
    ],
    [
      {
        type: "line",
        id: "l",
        points: [
          [0, 0, 0],
          [1, 2],
        ],
      },
    ],
    [
      {
        type: "arrow",
        id: "a->b",
        edge: ["a", "b"],
        points: [
          [1, 2],
          [3, 4],
        ],
      },
    ],
  ])
    expect(() => shapesToSvg(value as Shape[])).toThrow();
});

test("筆圧と元パスに許可した属性以外を読み込まない", () => {
  const item = {
    ...box("ink"),
    type: "freedraw",
    points: [
      [0, 0],
      [10, 10],
    ],
    pressures: [0, 1],
    simulatePressure: false,
  };
  checkItems([item], true);
  checkItems([{ ...item, pressures: [], simulatePressure: true }], true);
  for (const change of [
    { simulatePressure: 1 },
    { pressures: [] },
    { pressures: [0] },
    { pressures: [-1, 0] },
    { pressures: [1, 1.01] },
    { lastCommittedPoint: 1 },
    { customData: {} },
  ])
    expect(() => checkItems([{ ...item, ...change }], true)).toThrow();
  const line = { ...box("s"), type: "line", points: item.points };
  for (const customData of [
    null,
    {},
    { excalictl: {} },
    { excalictl: { d: 1 } },
    { excalictl: { d: path.d, src: "x" } },
    { excalictl: { d: path.d }, extra: 1 },
  ])
    expect(() => checkItems([{ ...line, customData }], true)).toThrow();
});

test("組み直した矩形と有向辺を SVG に戻し、再現できないスタイルは警告する", () => {
  const scene = diagram();
  const { shapes } = sceneToShapes(scene);
  expect(shapes).toHaveLength(3);
  expect(shapes[0]).toMatchObject({ id: "api", label: { text: "注文 API" } });
  expect(shapes[2]).toMatchObject({
    id: "api->db",
    edge: ["api", "db"],
    points: [
      [126, 70],
      [294, 70],
    ],
  });
  expect(shapesToSvg(shapes)).toContain('data-edge="api-&gt;db"');
  Object.assign(scene.elements[0], { roughness: 1, locked: true, opacity: 50 });
  const warnings = sceneToShapes(scene).warnings.join();
  for (const w of ["api: 手描き", "api: ロック"]) expect(warnings).toContain(w);
  expect(warnings).not.toContain("api: 不透明度");
  expect(shapesToSvg(sceneToShapes(scene).shapes)).toContain('opacity="0.5"');
  scene.elements[0].angle = 1;
  expect(() => sceneToShapes(scene)).toThrow(/回転/);
});

test("箱とラベルのグループ階層が異なるときだけ接続を外して警告する", () => {
  const scene = diagram();
  const [box, label] = scene.elements;
  box.groupIds = ["inner", "outer"];
  for (const ids of [[], ["inner", "outer"]]) {
    label.groupIds = ids;
    const { shapes, warnings } = sceneToShapes(scene);
    expect(shapesToSvg(shapes)).toContain('data-node="api"');
    expect(warnings.join()).toContain("api.label: ラベルを箱の中央に配置");
    expect(warnings.join()).not.toContain("api.label: 箱との接続");
    expect(warnings.join().includes("箱と同じグループ")).toBe(ids.length === 0);
  }
  for (const ids of [["outer"], ["other", "outer"], ["extra", "inner", "outer"]]) {
    label.groupIds = ids;
    const { shapes, warnings } = sceneToShapes(scene);
    expect(shapesToSvg(shapes)).not.toContain('data-node="api"');
    expect(warnings.join()).toContain("api.label: 箱との接続");
  }
});

test("グループ内のひし形や独自 ID のラベルは接続の解除を警告し、文字と ID を残す", () => {
  const scene = diagram();
  for (const e of scene.elements) e.groupIds = ["g"];
  const [api, , db, label] = scene.elements;
  api.type = "diamond";
  label.id = "custom";
  db.boundElements!.find((e) => e.type === "text")!.id = label.id;
  const { shapes, warnings } = sceneToShapes(scene);
  const svg = shapesToSvg(shapes);
  expect(svg).not.toContain("data-node=");
  expect(svg.match(/<text /g)).toHaveLength(2);
  expect(svg).toContain('<text id="api.label"');
  expect(svg).toContain(">注文 API</text>");
  expect(svg).toContain('<text id="custom"');
  expect(svg).toContain(">DB</text>");
  for (const id of ["api.label", "custom"]) expect(warnings.join()).toContain(id + ": 箱との接続");
});

test("グループ内のラベルが箱の直後にない場合は重なり順の変更を警告する", () => {
  const scene = diagram();
  for (const e of scene.elements) e.groupIds = ["g"];
  const [a, label, ...others] = scene.elements;
  scene.elements = [label, a, ...others];
  const { shapes, warnings } = sceneToShapes(scene);
  expect(shapesToSvg(shapes)).toContain('data-node="api"');
  expect(warnings.join()).toContain("api.label: 重なり順");
  expect(warnings.join()).not.toContain("db.label: 重なり順");
});

test("未編集の曲線だけ復元し、変更された頂点はそのまま出力する", () => {
  const data = diagram();
  const points = parse(path.d).map(([x, y]): [number, number] => [x - 10, y - 20]);
  const el = {
    ...box("wave", 50),
    type: "line" as const,
    y: 90,
    points,
    customData: { excalictl: { d: path.d } },
  };
  data.elements = [el];
  const { shapes } = sceneToShapes(data);
  expect(shapes[0]).toMatchObject({ type: "path", x: 40, y: 70, d: path.d });
  expect(shapesToSvg(shapes)).toContain('transform="translate(40 70)"');
  el.points[2][1] += 0.1;
  const moved = sceneToShapes(data);
  expect(moved.warnings.join()).toContain("wave: 頂点");
  expect(moved.shapes[0]).toMatchObject({
    type: "line",
    points: points.map(([x, y]) => [50 + x, 90 + y]),
  });
  el.points[2][1] -= 0.1;
  el.points[2][0] += 1;
  expect(sceneToShapes(data).shapes[0].type).toBe("line");
  el.points[2][0] -= 1;
  el.points.push([0, 0]);
  expect(sceneToShapes(data).shapes[0].type).toBe("line");
  el.strokeColor = "transparent";
  el.backgroundColor = "#123";
  expect(sceneToShapes(data).shapes[0].type).toBe("path");
});

test("手描き線と独立したテキストの位置、筆圧、グループ階層を復元する", () => {
  const data = diagram();
  const text = { ...data.elements[1], id: "text", containerId: null, groupIds: ["g"] };
  const stroke = {
    ...box("p", 100),
    type: "freedraw" as const,
    groupIds: ["nested", "g"],
    points: [
      [0, 0],
      [10, 15],
      [16, -2],
    ] as [number, number][],
    pressures: [0, 0.6, 1],
    simulatePressure: false,
  };
  data.elements = [
    text,
    stroke,
    { ...box("circle"), type: "ellipse", groupIds: ["g"] },
    box("end"),
  ];
  const result = sceneToShapes(data);
  expect(result.shapes).toMatchObject([
    {
      type: "group",
      id: "g",
      children: [
        {
          type: "text",
          id: "text",
          text: "注文 API",
          x: 70,
          y: 60,
          textAlign: "center",
          fontSize: 16,
          fill: "#123",
        },
        {
          type: "group",
          id: "nested",
          children: [
            {
              type: "freedraw",
              id: "p",
              points: [
                [100, 40],
                [110, 55],
                [116, 38],
              ],
              pressures: [0, 0.6, 1],
              simulatePressure: false,
            },
          ],
        },
        {
          type: "ellipse",
          id: "circle",
          x: 20,
          y: 40,
          width: 100,
          height: 60,
          fill: "transparent",
          stroke: "#123",
          strokeWidth: 1,
        },
      ],
    },
    { type: "rectangle", id: "end" },
  ]);
  expect(result.warnings.join()).toContain("p: 通常 SVG");
  expect(result.warnings.join()).toContain("text: 文字の位置");
  expect(result.warnings.join()).not.toContain("不透明度");
  stroke.opacity = 50;
  expect(sceneToShapes(data).warnings.join()).toContain("p: 不透明度");
  const svg = shapesToSvg(result.shapes);
  expect(svg).toContain('x="70" y="73.6" text-anchor="middle" fill="#123"');
  expect(svg).toContain('data-freedraw="pen" data-pressures="0 0.6 1"');
  data.elements.push({ ...box("late"), groupIds: ["nested", "g"] });
  expect(() => sceneToShapes(data)).toThrow(/グループ/);
  text.text = "a\nb";
  expect(() => sceneToShapes(data)).toThrow(/複数行/);
});

test("PNG の URL、位置と寸法を保持し、反転した画像を拒否する", () => {
  const data = diagram();
  const dataURL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  data.files = { logo: { id: "logo", mimeType: "image/png", created: 1, dataURL } };
  data.elements = [
    { ...box("pic"), type: "image", status: "saved", scale: [1, 1], fileId: "logo" },
  ];
  const { shapes } = sceneToShapes(data);
  const image = {
    type: "image",
    id: "pic",
    x: 20,
    y: 40,
    width: 100,
    height: 60,
    dataURL,
  } as const;
  expect(shapes).toEqual([image]);
  expect(shapesToSvg(shapes)).toContain(
    '<image id="pic" x="20" y="40" width="100" height="60" preserveAspectRatio="none" href="' +
      dataURL +
      '"/>',
  );
  const icons = Array.from({ length: 32 }, (_, i) => ({ ...image, id: "img" + i }));
  expect(shapesToSvg(icons).match(/<image /g)).toHaveLength(32);
  expect(() => shapesToSvg([...icons, image])).toThrow(/pic: PNG.*上限/);
  expect(() => shapesToSvg([{ ...image, dataURL: "invalid" }])).toThrow(/PNG/);
  data.elements[0].opacity = 80;
  expect(sceneToShapes(data).warnings.join()).toContain("pic: 不透明度");
  data.elements[0].scale = [1, -1];
  expect(() => sceneToShapes(data)).toThrow(/反転/);
});

test("矢印に戻せない接続と矢尻を警告し、接続先を作り出さない", () => {
  const data = diagram();
  data.elements[2].boundElements = data.elements[2].boundElements!.slice(0, 1);
  Object.assign(data.elements[4], { endBinding: null, startArrowhead: "dot", endArrowhead: null });
  const { warnings, shapes } = sceneToShapes(data);
  expect(warnings.join()).toContain("api->db: 接続先");
  expect(warnings.join()).toContain("api->db: 矢尻");
  expect(shapes.at(-1)).not.toHaveProperty("edge");
  const line = {
    ...box("l"),
    type: "line" as const,
    endArrowhead: "bar",
    points: [
      [0, 0],
      [120, 30],
    ] as [number, number][],
  };
  data.elements = [line];
  expect(sceneToShapes(data).warnings.join()).toContain("l: 線の矢尻");
  data.elements[0].endArrowhead = null;
  expect(sceneToShapes(data).warnings.join()).not.toContain("矢尻");
});

test("既定のスタイルで余分な警告を出さず、両端の接続や矢尻を変更するときだけ通知する", () => {
  const scene = diagram();
  const [api, , , , arrow] = scene.elements;
  api.backgroundColor = "#abc";
  const original = sceneToShapes(scene);
  const warnings = original.warnings.join();
  expect(warnings).toContain("編集履歴とキャンバス設定");
  expect(warnings).toContain("api->db: 矢印の接続位置");
  expect(warnings).not.toMatch(/ロック|塗り模様|破線|標準形|不透明度/);
  expect(original.shapes[0]).not.toHaveProperty("strokeStyle");
  expect(original.shapes[0]).not.toHaveProperty("opacity");
  for (const [start, end] of [
    ["dot", "arrow"],
    [null, "bar"],
  ]) {
    arrow.startArrowhead = start;
    arrow.endArrowhead = end;
    expect(sceneToShapes(scene).warnings.join()).toContain("api->db: 矢尻");
  }
  arrow.startBinding = arrow.endBinding = null;
  scene.elements = [arrow];
  expect(sceneToShapes(scene).warnings.join()).not.toContain("接続");
  arrow.points = [];
  expect(() => sceneToShapes(scene)).toThrow(/points/);
});

test("形状ごとの座標とサイズの境界で生成範囲を決める", () => {
  expect(
    shapesToSvg([{ type: "text", id: "caption", x: 40, y: 50, text: "Hello", fontSize: 20 }]),
  ).toContain('viewBox="24 34 132 52"');
  for (const fontSize of [1, 256])
    expect(shapesToSvg([{ type: "text", id: "t", x: 1, y: 2, text: "T", fontSize }])).toContain(
      'font-size="' + fontSize + '"',
    );
  expect(shapesToSvg([{ ...rect, width: 0.1, height: 10000, strokeWidth: 64 }])).toContain(
    'stroke-width="64"',
  );
  expect(shapesToSvg([{ ...rect, width: 10000, height: 0.1, strokeWidth: 0.1 }])).toContain(
    'height="0.1"',
  );
  expect(
    shapesToSvg([
      {
        type: "polygon",
        id: "tri",
        points: [
          [3, 4],
          [5, 6],
          [40, 50],
        ],
      },
    ]),
  ).toContain(
    '<polygon id="tri" stroke="#1e1e1e" stroke-width="2" fill="none" points="3,4 5,6 40,50"/>',
  );
  expect(
    shapesToSvg([
      {
        type: "arrow",
        id: "arrow",
        points: [
          [10, 12],
          [25, 90],
        ],
      },
    ]),
  ).toContain('marker-end="url(#excalictl-arrow)"');
  for (const shape of [
    { ...rect, x: 50001 },
    { ...rect, y: -50001 },
    { ...rect, height: 0 },
    { ...rect, width: 10001 },
    { ...rect, strokeWidth: 65 },
    { ...pen, pressures: [0, -1, 0] },
    { ...pen, pressures: [0, 0, NaN] },
    { ...pen, simulatePressure: "yes" },
    { ...rect, label: { text: "x", fontSize: 257 } },
    { ...rect, label: { text: "x", fill: "red" } },
    {
      type: "arrow",
      id: "bad",
      edge: ["a", "z"],
      points: [
        [0, 0],
        [4, 4],
      ],
    },
    { ...path, y: NaN },
    {
      type: "line",
      id: "line",
      points: [
        [0, 0],
        [NaN, 0],
      ],
    },
  ])
    expect(() => shapesToSvg([shape as Shape])).toThrow();
});

test("複合パスの暗黙の相対線と閉路後の移動を解釈する", () => {
  const parts = subpaths("M10 20L50 25Z m3 4 5 6 m1 2Q60 10 20 30", "mark");
  expect(parts[0].points).toEqual([
    [10, 20],
    [50, 25],
    [10, 20],
  ]);
  expect(parts[1].points).toEqual([
    [13, 24],
    [18, 30],
  ]);
  expect(parts[2].d).toBe("M 19 32 Q 60 10 20 30");
  expect(parts[2].points.at(-1)).toEqual([20, 30]);
  const d = "M0 0L1 2 M20 40h20";
  const svg = shapesToSvg([{ ...path, d, x: 5, y: 6 }]);
  expect(svg).toContain('viewBox="-11 -10 72 72"');
  expect(svg).toContain('d="' + d + '"');
  expect(() => shapesToSvg([{ ...path, d, fill: "#abcdef" }])).toThrow(/塗り/);
  expect(() =>
    shapesToSvg([
      { ...path, d },
      { ...rect, id: path.id + ".2" },
    ]),
  ).toThrow(/重複/);
  expect(() =>
    shapesToSvg([
      { ...rect, id: path.id + ".2" },
      { ...path, d },
    ]),
  ).toThrow(/重複/);
  expect(() => shapesToSvg([{ ...path, d: "M0 0L1 2".repeat(501) }])).toThrow(/上限/);
  expect(() => shapesToSvg([{ ...path, d: ("M0 0" + "L1 2".repeat(255)).repeat(20) }])).toThrow(
    /上限/,
  );
});

test("回転を含む表示範囲と透明度、線種、文字の基準点を書き出す", () => {
  const rotated = shapesToSvg([{ ...rect, rotation: 90, strokeStyle: "dotted", opacity: 29 }]);
  expect(rotated).toContain('transform="rotate(90 60 42)"');
  expect(rotated).toContain('stroke-dasharray="2 4"');
  expect(rotated).toContain('opacity="0.29"');
  const view = rotated
    .match(/viewBox="([^"]+)"/)![1]
    .split(" ")
    .map(Number);
  for (const [i, value] of [14, -24, 92, 132].entries()) expect(view[i]).toBeCloseTo(value);
  const tilted = shapesToSvg([{ ...rect, rotation: -45 }]);
  const side = (100 + 60) * Math.SQRT1_2 + 32;
  const bounds = tilted
    .match(/viewBox="([^"]+)"/)![1]
    .split(" ")
    .map(Number);
  for (const [i, value] of [60 - side / 2, 42 - side / 2, side, side].entries())
    expect(bounds[i]).toBeCloseTo(value);
  expect(shapesToSvg([{ ...rect, rotation: 0 }])).not.toContain("rotate(");
  expect(shapesToSvg([{ ...rect, rotation: (7 * 180) / Math.PI }])).toContain("rotate(");
  expect(() => shapesToSvg([{ ...rect, rotation: 402 }])).toThrow(/a: 回転角/);
  expect(shapesToSvg([{ ...rect, strokeStyle: "dashed", opacity: 0 }])).toContain(
    'opacity="0" stroke-dasharray="8 4"',
  );
  const text = { type: "text", id: "caption", text: "AB", x: 40, y: 50, fontSize: 20 } as const;
  expect(shapesToSvg([text])).toContain('<text id="caption" x="40" y="67" fill=');
  const right = shapesToSvg([{ ...text, textAlign: "right" }]);
  expect(right).toContain('text-anchor="end"');
  expect(right).toContain('viewBox="-16 34 72 52"');
  const middle = shapesToSvg([{ ...text, textAlign: "center" }]);
  expect(middle).toContain('text-anchor="middle"');
  expect(middle).toContain('viewBox="4 34 72 52"');
  for (const [bad, message] of [
    [{ ...rect, rotation: Infinity }, /回転角/],
    [{ ...rect, rotation: 30, label: { text: "Hi" } }, /ラベル付き/],
    [{ ...rect, strokeStyle: "double" }, /線種/],
    [{ ...rect, opacity: -1 }, /不透明度/],
    [{ ...rect, opacity: 101 }, /不透明度/],
    [{ ...text, textAlign: "bottom" }, /文字の揃え方/],
  ] as const)
    expect(() => shapesToSvg([bad as Shape])).toThrow(message);
});

test("回転した接続先の輪郭を基準に矢印を検査する", () => {
  const target = { ...box("b", 20), angle: Math.PI / 2 };
  const arrow = {
    ...box("a", 106),
    type: "arrow",
    y: 70,
    start: { id: "b" },
    points: [
      [0, 0],
      [45, 0],
    ],
  };
  checkItems([target, arrow]);
  expect(() => checkItems([target, { ...arrow, x: 126 }])).toThrow(/矢印の端/);
});

test("回転と線種を保持し、模様、ラベル接続と文字の不透明度の損失を通知する", () => {
  const scene = diagram();
  const [a, label] = scene.elements;
  Object.assign(a, {
    strokeStyle: "dashed",
    opacity: 38,
    angle: -Math.PI / 2,
    fillStyle: "hachure",
    backgroundColor: "#abc",
  });
  label.opacity = 65;
  const { shapes, warnings } = sceneToShapes(scene);
  expect(shapes[0]).toMatchObject({
    type: "rectangle",
    strokeStyle: "dashed",
    opacity: 38,
    rotation: -90,
  });
  const svg = shapesToSvg(shapes);
  expect(svg).toContain("rotate(-90 70 70)");
  expect(svg).toContain('stroke-dasharray="8 4"');
  for (const loss of ["api: 破線", "塗り模様", "api.label: 不透明度", "api.label: 箱との接続"])
    expect(warnings.join()).toContain(loss);
  a.backgroundColor = "transparent";
  expect(sceneToShapes(scene).warnings.join()).not.toContain("塗り模様");
});

test("直線と曲線を区別し、逆向きの大弧と縦方向に開いた塗りを復元する", () => {
  expect(hasCurve("M0 0L2 3Z")).toBe(false);
  expect(hasCurve("M0 0q1 3 2 5")).toBe(true);
  const d = "M0 0 A50 50 0 1 0 0 50";
  const arc = parse(d);
  expect(arc.length).toBeGreaterThan(24);
  expect(arc.at(-1)).toEqual([0, 50]);
  const scene = diagram();
  scene.elements = [
    {
      ...box("curve"),
      type: "line",
      strokeColor: "transparent",
      backgroundColor: "#abc",
      points: [...arc, [0, 0]],
      customData: { excalictl: { d } },
    },
  ];
  expect(sceneToShapes(scene).shapes[0]).toMatchObject({ type: "path", d });
});
