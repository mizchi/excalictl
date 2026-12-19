import { test, expect } from "vite-plus/test";
import { deflateSync } from "node:zlib";
import { checkScene, checkItems, checkFiles, decode, validText } from "../src/scene.ts";
import { diagram, box } from "./diagram.ts";

test("埋め込みシーンは圧縮の有無にかかわらず日本語を復元する", () => {
  const bytes = Buffer.from(JSON.stringify(diagram()));
  const envelope = (options: object) =>
    Buffer.from(
      JSON.stringify({
        version: "1",
        encoding: "bstring",
        compressed: false,
        encoded: bytes.toString("latin1"),
        ...options,
      }),
      "latin1",
    ).toString("base64");
  expect(decode(envelope({}))).toEqual(diagram());
  expect(
    decode(envelope({ compressed: true, encoded: deflateSync(bytes).toString("latin1") })),
  ).toEqual(diagram());
  for (const invalid of [
    { version: 1 },
    { encoding: "json" },
    { compressed: 0 },
    { encoded: 42 },
    { encoded: "{}x" },
  ]) {
    expect(() => decode(envelope(invalid))).toThrow(/metadata payload/);
  }
  expect(() => decode(envelope({}) + "!")).toThrow(/base64/);
});

test("v2 の図、キャンバスの既定値と範囲、属性の許可リストを検証する", () => {
  const base = diagram();
  checkScene(base);
  checkScene({
    ...base,
    appState: { gridSize: 1, gridStep: 1, gridModeEnabled: true, viewBackgroundColor: "#AABBCC" },
  });
  for (const invalid of [
    { version: 1 },
    { type: "svg" },
    { unknown: 0 },
    { elements: [] },
    { elements: [box("a"), box("a")] },
    { elements: [box("constructor")] },
    { elements: [box("bad id")] },
    { files: { unused: {} } },
  ])
    expect(() => checkScene({ ...base, ...invalid })).toThrow();
  for (const appState of [
    { gridSize: 0 },
    { gridStep: -1 },
    { gridModeEnabled: 1 },
    { viewBackgroundColor: "red" },
    { custom: false },
  ])
    expect(() => checkScene({ ...base, appState })).toThrow();
  const many = Array.from({ length: 500 }, (_, i) => box("b" + i));
  checkItems(many, true);
  expect(() => checkItems([...many, box("more")], true)).toThrow(/500/);
});

test("シーンの寸法、色、角度、履歴に範囲外の値を許さない", () => {
  const valid = {
    ...box("a"),
    x: -50000,
    y: 50000,
    angle: 7,
    width: 0.1,
    height: 10000,
    roughness: 3,
    strokeWidth: 64,
    opacity: 0,
    index: "a1",
    roundness: { type: 3, value: 0 },
  };
  checkItems([valid], true);
  for (const change of [
    { type: "frame" },
    { x: -50001 },
    { y: 50001 },
    { x: NaN },
    { y: "50" },
    { angle: 7.1 },
    { width: 0 },
    { height: 10001 },
    { strokeWidth: 0 },
    { strokeWidth: 65 },
    { opacity: -1 },
    { opacity: 101 },
    { roughness: 4 },
    { strokeColor: "#1234" },
    { backgroundColor: "red" },
    { fillStyle: "foo" },
    { strokeStyle: "foo" },
    { version: 1.5 },
    { groupIds: ["bad id"] },
    { locked: 0 },
    { index: "!" },
    { roundness: { type: 4 } },
    { roundness: { type: 1, value: -1 } },
    { isDeleted: true },
    { link: "link" },
    { frameId: "other" },
    { foo: 1 },
  ])
    expect(() => checkItems([{ ...valid, ...change }], true)).toThrow();
});

test("図形・ラベル・接続の片側だけを削除したシーンは拒否する", () => {
  for (const [index, change] of [
    [0, { boundElements: [] }],
    [0, { boundElements: [{ id: "ghost", type: "arrow" }] }],
    [1, { containerId: "db" }],
    [1, { autoResize: 1 }],
    [1, { originalText: "  " }],
    [1, { fontSize: 0 }],
    [1, { fontFamily: 12 }],
    [1, { textAlign: "custom" }],
    [1, { verticalAlign: "custom" }],
    [1, { lineHeight: 0 }],
    [4, { endArrowhead: "custom" }],
    [4, { elbowed: true }],
    [4, { startBinding: null }],
    [4, { endBinding: null }],
    [4, { startBinding: { elementId: "api", focus: 1.1, gap: 5 } }],
    [4, { startBinding: { elementId: "api", focus: 0, gap: -1 } }],
    [4, { points: [[0, 0]] }],
    [
      4,
      {
        points: [
          [1, 0],
          [1, 0],
        ],
      },
    ],
    [
      4,
      {
        points: [
          [0, 0],
          [0, 0],
        ],
      },
    ],
    [
      4,
      {
        points: [
          [0, 0],
          [1, 1, 1],
        ],
      },
    ],
    [
      4,
      {
        points: [
          [0, 0],
          [Infinity, 1],
        ],
      },
    ],
  ] as const) {
    const scene = diagram();
    Object.assign(scene.elements[index], change);
    expect(() => checkScene(scene)).toThrow();
  }
});

test("通常 SVG の矢印は箱の内側 1px から外側 12px まで許可する", () => {
  const arrow = { ...diagram().elements[4], start: { id: "api" }, end: { id: "db" } };
  const run = (x: number, end: number) =>
    checkItems([
      box("api"),
      box("db", 300),
      {
        ...arrow,
        x,
        points: [
          [0, 0],
          [end - x, 0],
        ],
      },
    ]);
  run(119, 288);
  run(132, 301);
  for (const [x, y] of [
    [118, 288],
    [133, 288],
    [120, 302],
    [120, 287],
  ])
    expect(() => run(x, y)).toThrow(/矢印/);
  expect(() => checkItems([arrow])).toThrow(/接続先/);
});

test("文字列の長さ・制御文字・不完全な Unicode を区別する", () => {
  for (const value of ["a\tb\nc", "字".repeat(2048)]) expect(validText(value)).toBe(true);
  for (const value of ["\t", null, 2, "A\u0000", "\ud800", "a".repeat(2049)])
    expect(validText(value)).toBe(false);
});

test("PNG の欠落、過剰、サイズ超過と形式の不一致を拒否する", () => {
  const data =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHocAAAAASUVORK5CYII=";
  const file = {
    id: "icon",
    created: 1,
    mimeType: "image/png",
    dataURL: "data:image/png;base64," + data,
  };
  const images = [{ type: "image", fileId: "icon" }];
  checkFiles({ icon: file }, images);
  const icons = Array.from({ length: 32 }, (_, i) => ({ ...file, id: "f" + i }));
  checkFiles(
    Object.fromEntries(icons.map((f) => [f.id, f])),
    icons.map((f) => ({ fileId: f.id, type: "image" })),
  );
  for (const index of [0, 10, -1]) {
    const bytes = Buffer.from(data, "base64");
    const at = index < 0 ? bytes.length + index : index;
    bytes[at] ^= 1;
    expect(() =>
      checkFiles(
        { icon: { ...file, dataURL: "data:image/png;base64," + bytes.toString("base64") } },
        images,
      ),
    ).toThrow(/PNG/);
  }
  expect(() => checkFiles({}, images)).toThrow();
  expect(() => checkFiles({ icon: file }, [])).toThrow();
  for (const change of [
    { mimeType: "image/jpeg" },
    { id: "a" },
    { created: 1.2 },
    { extra: true },
    { dataURL: data },
    { dataURL: file.dataURL + "x" },
  ])
    expect(() => checkFiles({ icon: { ...file, ...change } }, images)).toThrow();
  for (const offset of [16, 20]) {
    const bytes = Buffer.from(data, "base64");
    bytes.writeUInt32BE(513, offset);
    expect(() =>
      checkFiles(
        { icon: { ...file, dataURL: "data:image/png;base64," + bytes.toString("base64") } },
        images,
      ),
    ).toThrow(/PNG/);
  }
});

test("画像の元データ・状態・反転倍率を別々に検証する", () => {
  const image = { ...box("img"), type: "image", fileId: "f", status: "saved", scale: [1, -1] };
  checkItems([image], true);
  checkItems([{ ...image, scale: undefined }]);
  for (const change of [
    { status: "pending" },
    { crop: {} },
    { scale: [1, 0] },
    { scale: [2, 1] },
    { scale: null },
  ]) {
    expect(() => checkItems([{ ...image, ...change }], true)).toThrow(/未対応の画像/);
  }
  const images = Array.from({ length: 33 }, (_, i) => ({ fileId: "id" + i, type: "image" }));
  const files = Object.fromEntries(images.map((e) => [e.fileId, {}]));
  expect(() => checkFiles(files, images)).toThrow(/上限/);
});

test("ひし形では外接矩形と輪郭を区別して接続距離を測る", () => {
  const diamond = { ...box("d", 0), y: 0, type: "diamond", width: 120, height: 80 };
  const arrow = { ...diagram().elements[4], start: { id: "d" }, x: 90, y: 20 };
  checkItems([diamond, arrow]);
  checkItems([diamond, { ...arrow, x: 30, y: 60 }]);
  expect(() => checkItems([diamond, { ...arrow, x: 120, y: 0 }])).toThrow(/矢印/);
  expect(() => checkItems([diamond, { ...arrow, x: 60, y: 40 }])).toThrow(/矢印/);
});

test("折れ線の頂点数は各256、全体5000まで", () => {
  const line = (i: number, n: number) => ({
    ...box("l" + i),
    type: "line",
    points: Array.from({ length: n }, (_, x) => [0, x]),
  });
  const lines = Array.from({ length: 20 }, (_, i) => line(i, 250));
  checkItems(lines);
  checkItems([line(0, 256)]);
  expect(() => checkItems([line(0, 257)])).toThrow(/points/);
  expect(() => checkItems([...lines, line(20, 2)])).toThrow(/上限/);
});

test("必須の書式と逆参照を省略できない", () => {
  for (const [index, change] of [
    [0, { fillStyle: undefined }],
    [0, { strokeStyle: undefined }],
    [0, { index: 3 }],
    [1, { textAlign: undefined }],
    [1, { verticalAlign: undefined }],
    [0, { boundElements: [{ id: "api->db", type: "arrow" }] }],
    [2, { boundElements: [{ id: "db.label", type: "text" }] }],
  ] as const) {
    const scene = diagram();
    Object.assign(scene.elements[index], change);
    expect(() => checkScene(scene)).toThrow();
  }
});

test("参照先と矢印の両側で ID と型を照合する", () => {
  const base = diagram();
  const arrow = base.elements[4];
  const binding = arrow.startBinding!;
  for (const change of [
    { type: "line" },
    { lastCommittedPoint: [2, 2] },
    { startBinding: { ...binding, fixedPoint: [1] } },
    { startBinding: { ...binding, other: 1 } },
  ]) {
    const invalid = diagram();
    Object.assign(invalid.elements[4], change);
    expect(() => checkScene(invalid)).toThrow();
  }
  const copy = structuredClone(arrow);
  copy.id = "other";
  expect(() => checkScene({ ...base, elements: [...base.elements, copy] })).toThrow(/other.*接続/);
  const orphan = { ...base.elements[1], id: "orphan" };
  expect(() => checkScene({ ...base, elements: [...base.elements, orphan] })).toThrow(
    /orphan.*接続/,
  );
  for (const ref of [
    { type: "text", id: "db.label" },
    { type: "text", id: "api->db" },
    { type: "arrow", id: "api.label" },
    { type: "text", id: "api.label", unknown: 1 },
  ] as const) {
    const broken = diagram();
    broken.elements[0].boundElements?.push(ref);
    expect(() => checkScene(broken)).toThrow();
  }
});

test("曲がった辺は中継点ではなく最後の点で接続を判定する", () => {
  const edge = {
    id: "a->b",
    type: "arrow",
    strokeColor: "#000",
    x: 70,
    y: 106,
    start: { id: "a" },
    end: { id: "b" },
    points: [
      [0, 0],
      [260, 0],
      [260, 148],
    ],
  };
  const nodes = [box("a"), { ...box("b", 280), y: 260 }];
  checkItems([...nodes, edge]);
  expect(() =>
    checkItems([
      ...nodes,
      {
        ...edge,
        points: [
          [0, 0],
          [260, 148],
          [260, 0],
        ],
      },
    ]),
  ).toThrow(/矢印/);
});

test("不正な UTF-8 と展開後 2 MiB を超える埋め込みシーンを拒否する", () => {
  const payload = (data: Buffer) =>
    Buffer.from(
      JSON.stringify({
        version: "1",
        encoding: "bstring",
        compressed: true,
        encoded: deflateSync(data).toString("latin1"),
      }),
      "latin1",
    ).toString("base64");
  expect(() => decode(payload(Buffer.from([34, 255, 34])))).toThrow(/metadata/);
  const oversized = payload(Buffer.from(JSON.stringify("字".repeat(700000))));
  expect(() => decode(oversized)).toThrow(/metadata/);
});

test("Excalidraw の塗り、線種、矢尻の組み合わせを両端で許可する", () => {
  const scene = diagram();
  for (const fillStyle of ["solid", "hachure", "cross-hatch", "zigzag"]) {
    for (const strokeStyle of ["solid", "dotted", "dashed"]) {
      Object.assign(scene.elements[0], { type: "ellipse", fillStyle, strokeStyle });
      checkScene(scene);
    }
  }
  for (const head of [
    null,
    "arrow",
    "bar",
    "dot",
    "triangle",
    "circle",
    "diamond",
    "triangle_outline",
    "circle_outline",
    "diamond_outline",
  ]) {
    const arrow = scene.elements[4];
    arrow.startArrowhead = head;
    arrow.endArrowhead = head;
    checkScene(scene);
  }
});

test("壊れたシーンには対象と理由のあるエラーを返す", () => {
  const base = diagram();
  for (const [change, reason] of [
    [{ version: 3 }, /v2/],
    [{ appState: [] }, /appState/],
    [{ files: [] }, /files/],
    [{ appState: { viewBackgroundColor: "bad#fff" } }, /viewBackgroundColor/],
    [{ appState: { gridModeEnabled: 1 } }, /grid/],
    [{ elements: [box("a"), box("a")] }, /重複/],
  ] as const)
    expect(() => checkScene({ ...base, ...change })).toThrow(reason);
  for (const [change, reason] of [
    [{ type: "frame" }, /未対応の図形/],
    [{ x: Infinity }, /a: 座標/],
    [{ angle: 8 }, /a: 寸法または角度/],
    [{ backgroundColor: "x#abc" }, /a: 色/],
    [{ index: "!a" }, /a: 要素情報/],
    [{ index: "a!" }, /a: 要素情報/],
    [{ roundness: { type: 3, extra: 0 } }, /a: 未対応の属性/],
    [{ roundness: { type: 4 } }, /a: 角丸/],
    [{ fillStyle: "pattern" }, /a: スタイル/],
    [{ boundElements: {} }, /a: boundElements/],
    [{ boundElements: [{ type: "text", id: "no" }] }, /a: 逆参照/],
  ] as const)
    expect(() => checkItems([{ ...box("a"), ...change }], true)).toThrow(reason);
  expect(() => checkFiles({}, [{ type: "image", fileId: "" }])).toThrow(/PNG の ID/);
});
