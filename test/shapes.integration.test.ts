import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect } from "vite-plus/test";
import {
  diffScenes,
  openEditor,
  type Editor,
  shapesToSvg,
  sceneToShapes,
  type Shape,
} from "../src/index.ts";
let editor: Editor;
beforeAll(async () => {
  editor = await openEditor();
});
afterAll(() => editor.close());
const svg = (body: string) => '<svg xmlns="http://www.w3.org/2000/svg">' + body + "</svg>";

test("ひし形だけをネイティブの diamond にする", async () => {
  const result = await editor.convert(
    svg(
      '<polygon id="k" points="50,0 100,50 50,100 0,50"/><polygon id="other" points="50,0 100,50 50,90 0,50"/>',
    ),
  );
  expect(result.elements.map((e) => e.type)).toEqual(["diamond", "line"]);
});

test("曲線は折れ線で編集し、検査済みの d をシーンに保存する", async () => {
  const d = "M10 10 C30 120 80 90 100 30";
  const result = await editor.convert(
    svg('<path id="curve" stroke="#123" fill="none" d="' + d + '"/>'),
  );
  expect(result.warnings.join()).toContain("近似");
  expect((await editor.convert(result.svg)).elements[0]).toMatchObject({
    type: "line",
    customData: { excalictl: { d } },
  });
});

test("移動した曲線を戻し、頂点の編集は古い曲線で上書きしない", async () => {
  const d = "M 0 0 q 35 70 100 0";
  const result = await editor.convert(shapesToSvg([{ type: "path", id: "s", d, x: 10, y: 20 }]));
  const scene = JSON.parse(result.json);
  scene.elements[0].x += 50;
  const moved = sceneToShapes(scene);
  expect(moved.shapes[0]).toMatchObject({ id: "s", type: "path", d, x: 60, y: 20 });
  const again = await editor.convert(shapesToSvg(moved.shapes));
  expect(again.elements[0]).toMatchObject({ x: 60, y: 20, points: result.elements[0].points });
  scene.elements[0].points[1][0] += 2;
  const edited = sceneToShapes(scene);
  expect(edited.shapes[0].type).toBe("line");
  expect(edited.warnings.join()).toContain("頂点が変わった");
  expect((await editor.convert(shapesToSvg(edited.shapes))).elements[0].points).toEqual(
    scene.elements[0].points,
  );
  scene.elements[0].customData.excalictl.d = 'M0 0 L8 8" onclick="x';
  await expect(editor.convert(JSON.stringify(scene))).rejects.toThrow(/パス/);
  expect(() => sceneToShapes(scene)).toThrow(/パス/);
});

test("形状、グループ、文字と筆圧を SDK の保存形式両方から取り出せる", async () => {
  const strokes = [
    {
      type: "freedraw",
      id: "pen",
      points: [
        [0, 0],
        [12, 40],
        [64, 5],
      ],
      pressures: [0.1, 1, 0.3],
    },
    {
      type: "freedraw",
      id: "mouse",
      points: [
        [0, 20],
        [4, 40],
        [54, 65],
      ],
    },
  ] as const;
  const shapes = [
    {
      type: "group",
      id: "g",
      children: [
        { type: "rectangle", id: "r", x: 0, y: 0, width: 120, height: 40, fill: "#abcdef" },
        { type: "group", id: "inner", children: strokes },
        { type: "ellipse", id: "e", x: 210, y: 40, width: 100, height: 50 },
      ],
    },
    { type: "diamond", id: "k", x: 400, y: 0, width: 100, height: 50 },
    {
      type: "polygon",
      id: "p",
      points: [
        [10, 100],
        [30, 180],
        [50, 128],
      ],
      fill: "#abc",
    },
    {
      type: "arrow",
      id: "ar",
      points: [
        [0, 40],
        [30, 50],
      ],
    },
    { type: "text", id: "t", x: 1, y: 60, text: "a < b & c" },
  ] as const satisfies readonly Shape[];
  const result = await editor.convert(shapesToSvg(shapes));
  expect(result.elements.map((e) => e.type)).toEqual([
    "rectangle",
    "freedraw",
    "freedraw",
    "ellipse",
    "diamond",
    "line",
    "arrow",
    "text",
  ]);
  for (const input of [result.svg, result.json]) {
    const native = await editor.convert(input);
    const projected = sceneToShapes(JSON.parse(native.json));
    expect(projected.warnings.join()).toContain("筆圧");
    const plain = shapesToSvg(projected.shapes);
    expect(plain).not.toContain("payload-start");
    const again = await editor.convert(plain);
    expect(again.elements[1]).toMatchObject({
      groupIds: ["inner", "g"],
      pressures: [0.1, 1, 0.3],
      simulatePressure: false,
      points: [
        [0, 0],
        [12, 40],
        [64, 5],
      ],
    });
    expect(again.elements[2]).toMatchObject({
      groupIds: ["inner", "g"],
      simulatePressure: true,
      pressures: [],
    });
    expect(again.elements[7].text).toBe("a < b & c");
  }
});
test("PNG を埋め込み、他の画像は拒否する", async () => {
  const dataURL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const shape = { type: "image", id: "im", x: 1, y: 2, width: 30, height: 40, dataURL } as const;
  const { json } = await editor.convert(shapesToSvg([shape]));
  expect(sceneToShapes(JSON.parse(json)).shapes[0]).toEqual(shape);
  const icons = Array.from({ length: 32 }, (_, i) => ({ ...shape, id: "img" + i, x: 40 * i }));
  const result = await editor.convert(shapesToSvg(icons));
  expect(sceneToShapes(JSON.parse(result.json)).shapes).toEqual(icons);
  expect(() => shapesToSvg([...icons, shape])).toThrow(/PNG.*上限/);
  expect(() => shapesToSvg([{ ...shape, dataURL: "https://example.org/image.png" }])).toThrow(
    /PNG/,
  );
  await expect(
    editor.convert(
      svg(
        '<image width="1" height="1" href="https://example.org/image.png" preserveAspectRatio="none"/>',
      ),
    ),
  ).rejects.toThrow(/外部参照/);
});

test("通常 SVG への書き出しでも箱とラベルと矢印の接続を残す", async () => {
  const source = svg(
    '<g data-node="a"><rect width="100" height="60"/><text>Start</text></g><rect id="b" x="160" width="100" height="60"/><defs><marker id="head"><path d="M0 0L10 5L0 10Z"/></marker></defs><line data-edge="a->b" marker-end="url(#head)" x1="106" y1="30" x2="154" y2="30" stroke="#123"/>',
  );
  const native = await editor.convert(source);
  const { shapes } = sceneToShapes(JSON.parse(native.json));
  const again = await editor.convert(shapesToSvg(shapes));
  expect(again.elements.find((e) => e.id === "a.label")).toMatchObject({
    containerId: "a",
    text: "Start",
  });
  expect(again.quality.connections).toEqual({ retained: 1, total: 1 });
});

test("楕円弧と滑らかな曲線を編集用に近似し、元のパスを復元する", async () => {
  const d = "M0 0 A50 50 0 0 1 100 0 Q130 20 160 0 t60 0 C230 50 270 50 280 0 s50 -50 60 0";
  const native = await editor.convert(
    svg('<path id="arc" stroke="#123" fill="none" d="' + d + '"/>'),
  );
  expect(native.fidelity).toBe("approximate");
  const pts = native.elements[0].points!;
  expect(pts.some(([x, y]) => Math.abs(x - 50) < 1e-6 && Math.abs(y + 50) < 1e-6)).toBe(true);
  expect(pts.at(-1)).toEqual([340, 0]);
  expect(sceneToShapes(JSON.parse(native.json)).shapes[0]).toMatchObject({ type: "path", d });
});

test("塗りのため自動で閉じた曲線でも d を取り出せる", async () => {
  const d = "M0 0 Q30 60 90 10";
  const initial = await editor.convert(svg('<path id="filled" d="' + d + '"/>'));
  expect(sceneToShapes(JSON.parse(initial.json)).shapes[0]).toMatchObject({ type: "path", d });
});
test("変換ごとに無警告、近似、PNG 化を区別する", async () => {
  expect((await editor.lint(svg('<rect width="100" height="20"/>'))).fidelity).toBe("exact");
  const icon =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M1 1H5V5H1Z M12 12H20V20H12Z"/></svg>';
  await expect(editor.convert(icon)).rejects.toThrow(/パス/);
  const result = await editor.convert(icon, { profile: "import" });
  expect(result.fidelity).toBe("rasterized");
  expect((await editor.lint(result.svg)).fidelity).toBe("exact");
  const plain = shapesToSvg(sceneToShapes(JSON.parse(result.json)).shapes);
  expect((await editor.lint(plain, { profile: "import" })).fidelity).toBe("approximate");
});

test("繰り返し通常 SVG に戻しても矢印の長さと中継点が変化しない", async () => {
  const shapes = [
    { type: "rectangle", id: "head", x: 0, y: 0, width: 80, height: 80 },
    { type: "rectangle", id: "tail", x: 160, y: 40, width: 80, height: 80 },
    {
      type: "arrow",
      id: "head->tail",
      edge: ["head", "tail"],
      points: [
        [86, 40],
        [120, 40],
        [154, 80],
      ],
    },
    {
      type: "arrow",
      id: "back",
      points: [
        [150, 150],
        [30, 90],
      ],
    },
  ] as const;
  let source = shapesToSvg(shapes);
  for (let i = 0; i < 3; i++) {
    const result = await editor.convert(source);
    const { shapes: projected } = sceneToShapes(JSON.parse(result.json));
    expect(projected.slice(2)).toMatchObject(shapes.slice(2));
    source = shapesToSvg(projected);
  }
});

test("GUI の矢印 ID と接続先を別々に保持し、接続が外れた矢印も保存できる", async () => {
  const shapes = [
    { type: "rectangle", id: "a", x: 0, y: 0, width: 100, height: 60 },
    { type: "rectangle", id: "b", x: 160, y: 0, width: 100, height: 60 },
    {
      type: "arrow",
      id: "gui-id",
      edge: ["a", "b"],
      points: [
        [106, 30],
        [154, 30],
      ],
    },
    {
      type: "arrow",
      id: "a->b",
      points: [
        [0, 120],
        [100, 140],
      ],
    },
  ] as const;
  const native = await editor.convert(shapesToSvg(shapes));
  const projected = sceneToShapes(JSON.parse(native.json));
  expect(projected.shapes).toMatchObject(shapes);
  expect(native.quality.connections).toEqual({ total: 2, retained: 1 });
  expect(native.elements[3].startBinding).toBeNull();
});

test("原点まわりの回転を図形の中心に換算し、重なり、破線、点線を再現する", async () => {
  const input = svg(
    '<g transform="translate(100,20)"><rect id="card" x="10" y="20" width="40" height="20" transform="rotate(90)" opacity="0.4" fill="#123" stroke="#456" stroke-dasharray="8 4"/></g><ellipse id="orbit" cx="160" cy="80" rx="50" ry="15" transform="rotate(-30 160 80)" stroke="#123" stroke-dasharray="2,4" fill="none"/>',
  );
  const first = await editor.convert(input);
  expect(first.elements[0]).toMatchObject({
    x: 50,
    y: 40,
    width: 40,
    height: 20,
    angle: Math.PI / 2,
    strokeStyle: "dashed",
    opacity: 40,
  });
  expect(first.elements[1].angle).toBeCloseTo(-Math.PI / 6);
  expect(first.elements[1].strokeStyle).toBe("dotted");
  const plain = shapesToSvg(sceneToShapes(JSON.parse(first.json)).shapes);
  expect(plain).toContain("rotate(90 70 50)");
  const next = await editor.convert(plain);
  for (const [i, a] of first.elements.entries()) {
    const b = next.elements[i];
    expect([b.x, b.y, b.opacity, b.strokeStyle]).toEqual([a.x, a.y, a.opacity, a.strokeStyle]);
    expect(b.angle).toBeCloseTo(a.angle);
  }
});

test("塗りのない複合パスをグループ化し、相対移動と個別の曲線を残す", async () => {
  const input = svg(
    '<path id="signal" d="M10 20h40 m10 5 10 10 L90 0 M30 30Q50 60 70 30" fill="none" stroke="#456" transform="translate(4,8)"/>',
  );
  const initial = await editor.convert(input);
  expect(initial.quality).toMatchObject({ editable: 3, images: [] });
  expect(initial.warnings.join()).toContain("分割");
  expect(initial.elements.map((e) => [e.id, e.groupIds, e.x, e.y])).toEqual([
    ["signal.1", ["signal"], 14, 28],
    ["signal.2", ["signal"], 64, 33],
    ["signal.3", ["signal"], 34, 38],
  ]);
  expect(initial.elements[1].points).toEqual([
    [0, 0],
    [10, 10],
    [30, -25],
  ]);
  const restored = sceneToShapes(JSON.parse(initial.json));
  const plain = shapesToSvg(restored.shapes);
  expect(plain).toContain('d="M30 30Q50 60 70 30"');
  const next = await editor.convert(plain);
  expect(next.elements.map((e) => [e.id, e.groupIds, e.points])).toEqual(
    initial.elements.map((e) => [e.id, e.groupIds, e.points]),
  );
});

for (const [name, count] of Object.entries({
  allocation: 13,
  cards: 10,
  circuit: 28,
  decision: 13,
  orbits: 8,
  sequence: 19,
  series: 14,
  sets: 9,
})) {
  test(name + " の全要素が編集可能で、保存と通常 SVG への書き戻しを繰り返せる", async () => {
    const file = new URL("../examples/patterns/" + name + ".svg", import.meta.url);
    const initial = await editor.convert(readFileSync(file, "utf8"));
    expect(initial.quality).toMatchObject({ total: count, editable: count, images: [] });
    if (name === "decision") expect(initial.quality.connections).toEqual({ retained: 3, total: 3 });
    const scene = JSON.parse(initial.json);
    let input = initial.svg;
    for (let i = 0; i < 2; i++) {
      const saved = await editor.convert(input, { nativeOnly: true });
      expect(diffScenes(scene, JSON.parse(saved.json))).toEqual([]);
      const plain = shapesToSvg(sceneToShapes(JSON.parse(saved.json)).shapes);
      const again = await editor.convert(plain);
      expect(diffScenes(scene, JSON.parse(again.json))).toEqual([]);
      input = again.json;
    }
  });
}

test("寸法指定のある無名の複合アイコンは import 時だけ PNG としてサイズを保つ", async () => {
  const icon =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path stroke="#123" fill="none" d="M2 12H22 M12 2V22"/></svg>';
  const direct = await editor.convert(icon);
  expect(direct.quality.editable).toBe(2);
  const imported = await editor.convert(icon, { profile: "import" });
  expect(imported.fidelity).toBe("rasterized");
  expect(imported.svg).toContain('viewBox="0 0 24 24"');
  expect(imported.warnings.join()).toContain("PNG");
});

test("非対応の変換、破線や透明度の不正値、塗りを含む複合パスを拒否する", async () => {
  for (const body of [
    '<g transform="rotate(15)"><rect width="50" height="40"/></g>',
    '<rect width="50" height="40" transform="rotate(15 10)"/>',
    '<ellipse rx="30" ry="20" transform="rotate(30) translate(4 8)"/>',
    '<polygon points="0,0 2,3 4,0" transform="rotate(30)"/>',
    '<rect width="50" height="40" opacity="-0.1"/>',
    '<path d="M1 2L2 3" stroke="#123" opacity="1.01"/>',
    '<path d="M1 2L2 3" stroke="#123" stroke-dasharray="1 2 3 4"/>',
    '<path d="M1 2L2 3" stroke="#123" stroke-dasharray="1 0"/>',
    '<path d="M1 2L2 3M4 3L10 10" stroke="#123" fill="#abc"/>',
    '<path d="M1 2L2 3M4 3L10 10" stroke="#123" fill="none" data-edge="a->b"/>',
  ])
    await expect(editor.convert(svg(body))).rejects.toThrow();
});

test("31 階層にまとめたラベル付き矩形をグループごと読み戻せる", async () => {
  const ids = Array.from({ length: 31 }, (_, i) => "group" + i);
  const shape = ids.reduce<Shape>((child, id) => ({ type: "group", id, children: [child] }), {
    type: "rectangle",
    id: "box",
    x: 0,
    y: 0,
    width: 120,
    height: 50,
    label: { text: "API" },
  });
  const source = shapesToSvg([shape]);
  const result = await editor.convert(source);
  expect(result.elements).toMatchObject([
    { id: "box", groupIds: ids },
    { id: "box.label", containerId: "box", text: "API", groupIds: ids },
  ]);
  const tooDeep = source.replace("<g ", "<g><g ").replace("</svg>", "</g></svg>");
  await expect(editor.convert(tooDeep)).rejects.toThrow(/深すぎ/);
});

test("図ごとのグループをまとめても通常 SVG に戻したときにラベルが外れない", async () => {
  const original = await editor.convert(
    shapesToSvg(
      ["first", "second"].map((id, i) => ({
        type: "group",
        id,
        children: [
          {
            type: "rectangle",
            id: id + ".box",
            x: 200 * i,
            y: 0,
            width: 120,
            height: 50,
            label: { text: id },
          },
        ],
      })),
    ),
  );
  expect(original.elements.map((e) => e.id)).toEqual([
    "first.box",
    "first.box.label",
    "second.box",
    "second.box.label",
  ]);
  const { shapes, warnings } = sceneToShapes(JSON.parse(original.json));
  expect(warnings.join()).not.toContain("重なり順");
  const plain = shapesToSvg(shapes);
  const saved = await editor.convert(plain);
  expect(diffScenes(JSON.parse(original.json), JSON.parse(saved.json))).toEqual([]);
  for (const id of ["first", "second"]) {
    const box = id + ".box";
    expect(saved.elements.find((e) => e.id === box)?.groupIds).toEqual([id]);
    expect(saved.elements.find((e) => e.id === box + ".label")).toMatchObject({
      containerId: box,
      groupIds: [id],
    });
  }
});
