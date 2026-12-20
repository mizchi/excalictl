import { expect, test } from "vite-plus/test";
import { openEditor, shapesToSvg, sceneToShapes, searchIcons, type Scene } from "../src/index.ts";

const svg = (body: string) => '<svg xmlns="http://www.w3.org/2000/svg">' + body + "</svg>";
const db =
  '<use id="db" data-icon="lucide:database" x="40" y="20" data-size="72" stroke="#2451bc"/>';

test("閉じた後に続く線、点、穴のある輪郭もベクターで保持する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const names = ["scale", "calendar-fold", "mop", "circle-divide", "square-divide", "search-large"];
  const result = await editor.convert(
    svg(
      names.map((n, i) => `<use id="i${i}" x="${i * 80}" y="0" data-icon="lucide:${n}"/>`).join(""),
    ),
  );
  expect(result.quality.images).toEqual([]);
  expect(new Set(result.elements.flatMap((e) => e.groupIds)).size).toBe(6);
  expect(
    result.elements.filter((e) => e.groupIds.includes("i3") && e.type === "ellipse"),
  ).toHaveLength(3);
});

test("Lucide は元の重なり順で編集可能なグループにし、再読込と通常 SVG への変換にも残す", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const source = svg(
    '<g id="outer" data-group="true" transform="translate(8 6)"><rect id="bg" width="180" height="150" fill="#fff"/>' +
      db +
      '<text id="label" x="40" y="124">Store</text></g>',
  );
  const result = await editor.convert(source, { visual: true });
  expect(result.quality.images).toEqual([]);
  expect(result.elements.map((e) => e.type)).toEqual([
    "rectangle",
    "ellipse",
    "line",
    "line",
    "text",
  ]);
  expect(result.elements[1]).toMatchObject({
    groupIds: ["db", "outer"],
    x: 57,
    y: 32,
    width: 54,
    height: 18,
    strokeColor: "#2451bc",
    strokeWidth: 6,
  });
  expect(result.warnings.join()).toMatch(/lucide:database.*近似/);
  expect(result.visual?.findings).toEqual([]);
  for (const input of [result.svg, result.json]) {
    const edited = await editor.convert(input, { nativeOnly: true, text: "label=Orders" });
    expect(edited.elements[1].groupIds).toEqual(["db", "outer"]);
    expect(edited.elements.at(-1)?.text).toBe("Orders");
    const plain = shapesToSvg(sceneToShapes(JSON.parse(edited.json)).shapes);
    expect((await editor.convert(plain)).quality).toEqual(result.quality);
  }
});

test("型付き原稿と compact の参照を解決し、ロゴは縦横比を保って PNG 化を警告する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const source = shapesToSvg([
    { type: "icon", id: "cache", name: "logos:redis", x: 0, y: 0, size: 64 },
  ]);
  const result = await editor.convert(source);
  expect(result.fidelity).toBe("rasterized");
  expect(result.warnings.join()).toMatch(/logos:redis.*PNG/);
  expect(result.quality.images).toEqual(["cache"]);
  expect(result.elements[0]).toMatchObject({ width: 64, height: 55, x: 0, y: 4.5 });
  const before: Scene = JSON.parse(result.json);
  const after: Scene = JSON.parse((await editor.convert(result.svg, { nativeOnly: true })).json);
  expect(after.files).toEqual(before.files);
  const compact = await editor.convert(svg(db + '<text id="api" x="250" y="50">API</text>'), {
    profile: "compact",
  });
  expect(compact.quality.editable).toBe(5);
  expect(compact.elements[0].groupIds).toEqual(["db"]);
});

test("viewBox の原点が異なるロゴ、内部参照を持つロゴを埋め込み、同じロゴを共有する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const source = shapesToSvg([
    { type: "icon", name: "logos:solidjs-icon", id: "a", x: 0, y: 0 },
    { type: "icon", name: "logos:deploy", id: "b", x: 100, y: 0 },
    { type: "icon", name: "logos:solidjs-icon", id: "c", x: 200, y: 0 },
  ]);
  const result = await editor.convert(source);
  expect(result.quality.images).toEqual(["a", "b", "c"]);
  expect(Object.keys(JSON.parse(result.json).files)).toHaveLength(2);
});

test("不明なアイコンや外部参照、寸法違反、競合する指定は保存前に拒否する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  expect(searchIcons("million-icon")).not.toContain("logos:million-icon");
  await expect(
    editor.convert(svg('<use id="blank" x="0" y="0" data-icon="logos:million-icon"/>')),
  ).rejects.toThrow(/空/);
  await expect(
    editor.convert(svg(db + '<text id="db" x="0" y="0">DB</text>'), { profile: "compact" }),
  ).rejects.toThrow(/重複/);
  for (const input of [
    db.replace("database", "no-such-icon"),
    db.replace("lucide:database", "https://example.com/db.svg"),
    db.replace("72", "0"),
    db.replace("72", "513"),
    db.replace("id=", 'href="#x" id='),
    db.replace("lucide:database", "logos:redis"),
    db + db,
  ])
    await expect(editor.convert(svg(input))).rejects.toThrow();
});
