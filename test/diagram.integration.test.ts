import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { test, type TestContext } from "vite-plus/test";
import {
  defineDiagram,
  diffScenes,
  openEditor,
  sceneToShapes,
  shapesToSvg,
  type Result,
} from "../src/index.ts";

declare const gui: typeof import("./gui.ts");

const data = {
  nodes: {
    api: { label: "API", x: 140, y: 60 },
    cache: { label: "Redis", x: 405, y: 60, fill: "#a5d8ff" },
    db: { label: "DB", x: 670, y: 60 },
    log: { label: "Log", x: 100, y: 200 },
  },
  edges: [
    ["api", "cache"],
    ["cache", "db"],
    ["api", "log"],
  ],
} as const;

function verifyDiagram({ elements, quality }: Result, label: string, dx: number) {
  assert.equal(quality.editable, 11);
  assert.deepEqual(quality.text, { retained: 4, total: 4 });
  assert.deepEqual(quality.connections, { retained: 3, total: 3 });
  for (const [id, node] of Object.entries(data.nodes)) {
    const box = elements.find((e) => e.id === id);
    const text = elements.find((e) => e.id === id + ".label");
    assert.ok(box && text);
    assert.equal(box.type, "rectangle");
    if ("fill" in node) assert.equal(box.backgroundColor, node.fill);
    assert.equal(box.x + box.width / 2, node.x + (id === "cache" ? dx : 0));
    assert.equal(box.y + box.height / 2, node.y);
    assert.equal(text.containerId, id);
    assert.equal(text.text, id === "cache" ? label : node.label);
    assert.ok(box.boundElements?.some((ref) => ref.id === text.id));
  }
  for (const [from, to] of data.edges) {
    const edge = elements.find((e) => e.id === from + "->" + to);
    assert.equal(edge?.startBinding?.elementId, from);
    assert.equal(edge?.endBinding?.elementId, to);
  }
}

function arrowTip({ elements }: Result) {
  const arrow = elements.find((e) => e.id === "api->cache");
  const end = arrow?.points?.at(-1);
  assert.ok(arrow && end);
  return arrow.x + end[0];
}

async function startGui(t: TestContext) {
  const { outputFiles } = await build({
    entryPoints: [resolve(import.meta.dirname, "gui.ts")],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "gui",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
  });
  const browser = await chromium.launch();
  t.onTestFinished(() => browser.close());
  return async (source: string) => {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: "text/html",
            body: '<!doctype html><body style="margin:0"><div id="app" style="height:100vh"></div></body>',
          })
        : route.abort(),
    );
    await page.goto("http://localhost/");
    await page.addStyleTag({
      path: resolve(
        import.meta.dirname,
        "../node_modules/@excalidraw/excalidraw/dist/prod/index.css",
      ),
    });
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate((input) => gui.mount(input), source);
    return page;
  };
}

test("ライブラリから複製した一方を GUI で動かし、素材内の接続を保持する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const { elements } = await defineDiagram({
    nodes: { a: { label: "API", x: 0, y: 0 }, b: { label: "DB", x: 240, y: 0 } },
    edges: [["a", "b"]],
  }).convert(editor);
  const library = JSON.stringify({
    type: "excalidrawlib",
    version: 2,
    libraryItems: [{ id: "flow", elements }],
  });
  const source = shapesToSvg([
    { type: "icon", id: "one", name: "lib:flow", x: 0, y: 0, size: 408 },
    { type: "icon", id: "two", name: "lib:flow", x: 480, y: 0, size: 408 },
  ]);
  const initial = await editor.convert(source, { library });
  const mount = await startGui(t);
  const page = await mount(initial.svg);
  await page.waitForFunction(() => !!gui.element("one.a"));
  const { x, y } = await page.evaluate(() => gui.center("one.a"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 60, { steps: 8 });
  await page.mouse.up();
  const saved = await page.evaluate(() => gui.save());
  for (const input of [saved.svg, saved.json]) {
    const after = await editor.convert(input, { nativeOnly: true });
    assert.deepEqual(after.quality.connections, { retained: 2, total: 2 });
    for (const e of initial.elements) {
      const moved = after.elements.find((v) => v.id === e.id);
      assert.equal(moved?.y, e.y - (e.id.startsWith("one.") ? 60 : 0), e.id);
      assert.deepEqual(moved?.groupIds, e.groupIds);
    }
  }
});

test("型付き原稿 → Excalidraw GUI → JSON・埋め込み SVG → 型付き原稿の往復で接続と編集を保持する", async (t) => {
  const diagram = defineDiagram(data);
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const initial = await diagram.convert(editor);
  verifyDiagram(initial, "Redis", 0);
  assert.deepEqual(initial.warnings, []);
  const mount = await startGui(t);
  for (const source of [initial.svg, initial.json]) {
    const page = await mount(source);
    await page.waitForFunction(() => !!gui.element("cache"));
    const { x, y } = await page.evaluate(() => gui.center("cache"));
    const before = await page.evaluate(() => gui.element("cache")!.x);
    await page.mouse.dblclick(x, y);
    const field = page.locator("textarea:visible");
    assert.equal(await field.inputValue(), "Redis");
    await field.fill("Valkey");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const label = gui.element("cache.label");
      return label?.type === "text" && label.text === "Valkey";
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 50, y, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction((left) => gui.element("cache")?.x === left, before + 50);
    const saved = await page.evaluate(() => gui.save());
    await page.close();

    for (const edited of [saved.svg, saved.json]) {
      const actual = await editor.convert(edited, { nativeOnly: true });
      verifyDiagram(actual, "Valkey", 50);
      assert.equal(arrowTip(actual) - arrowTip(initial), 50);
      const { spec, ops, warnings } = await diagram.sync(editor, edited);
      assert.deepEqual(ops, [
        ["move", "cache", 50, 0],
        ["text", "cache", "Valkey"],
      ]);
      assert.deepEqual(warnings, actual.warnings);
      assert.deepEqual(spec, {
        ...data,
        nodes: { ...data.nodes, cache: { ...data.nodes.cache, x: 455, label: "Valkey" } },
      });
      const synced = await defineDiagram(spec).convert(editor);
      verifyDiagram(synced, "Valkey", 50);
      assert.equal(arrowTip(synced), arrowTip(actual));
    }
  }
  const changed = JSON.parse(initial.json);
  changed.elements[0].backgroundColor = "#ff0000";
  await assert.rejects(diagram.sync(editor, JSON.stringify(changed)), /backgroundColor/);
});

test("GUI でグループ化した図を組み直し、通常 SVG に戻してもラベルと矢印の接続を保つ", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const diagram = await defineDiagram(data).convert(editor);
  const { shapes: children } = sceneToShapes(JSON.parse(diagram.json));
  const initial = await editor.convert(shapesToSvg([{ type: "group", id: "all", children }]));
  const mount = await startGui(t);
  const page = await mount(initial.svg);
  await page.waitForFunction(() => !!gui.element("cache"));
  const { x, y } = await page.evaluate(() => gui.center("cache"));
  await page.mouse.click(x, y);
  await page.keyboard.press("ControlOrMeta+Shift+g");
  await page.waitForFunction(() => gui.element("cache")?.groupIds.length === 0, undefined, {
    timeout: 4000,
  });
  await page.keyboard.press("ControlOrMeta+g");
  await page.waitForFunction(() => gui.element("cache.label")?.groupIds.length === 1, undefined, {
    timeout: 4000,
  });
  const saved = await page.evaluate(() => gui.save());
  for (const input of [saved.json, saved.svg]) {
    const grouped = await editor.convert(input, { nativeOnly: true });
    const { shapes, warnings } = sceneToShapes(JSON.parse(grouped.json));
    assert.ok(!warnings.some((warning) => warning.includes("箱との接続を外し")));
    const again = await editor.convert(shapesToSvg(shapes));
    verifyDiagram(again, "Redis", 0);
    assert.deepEqual(diffScenes(JSON.parse(grouped.json), JSON.parse(again.json)), []);
  }
});

test("Excalidraw GUI で曲線を移動し、両方の保存形式から移動後のパスを再生成する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const d = "M0 0 Q80 -60 160 0 L160 100 L0 100 Z";
  const initial = await editor.convert(
    shapesToSvg([
      { type: "path", id: "contour", x: 60, y: 80, d, fill: "#a5d8ff" },
      {
        type: "freedraw",
        id: "ink",
        points: [
          [380, 100],
          [410, 150],
          [450, 90],
        ],
        pressures: [0.1, 0.8, 0.4],
      },
    ]),
  );
  const mount = await startGui(t);
  const page = await mount(initial.svg);
  await page.waitForFunction(() => !!gui.element("contour"));
  const { x, y } = await page.evaluate(() => gui.center("contour"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 25, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => gui.element("contour")?.x === 100, undefined, { timeout: 4000 });
  const saved = await page.evaluate(() => gui.save());
  for (const input of [saved.json, saved.svg]) {
    const result = await editor.convert(input, { nativeOnly: true });
    const { shapes } = sceneToShapes(JSON.parse(result.json));
    assert.deepEqual(
      shapes.map((s) => s.type),
      ["path", "freedraw"],
    );
    const [path, pen] = shapes;
    assert.ok(path.type === "path" && pen.type === "freedraw");
    assert.deepEqual([path.d, path.x, path.y], [d, 100, 105]);
    assert.deepEqual(pen.pressures, [0.1, 0.8, 0.4]);
    const again = await editor.convert(shapesToSvg(shapes));
    assert.deepEqual(again.elements[0].points, initial.elements[0].points);
    assert.deepEqual([again.elements[0].x, again.elements[0].y], [100, 105]);
  }
});
