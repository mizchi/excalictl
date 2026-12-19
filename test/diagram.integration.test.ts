import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { test } from "vite-plus/test";
import { defineDiagram, openEditor, type Result } from "../src/index.ts";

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

test("型付き原稿 → Excalidraw GUI → JSON・埋め込み SVG → 型付き原稿の往復で接続と編集を保持する", async (t) => {
  const diagram = defineDiagram(data);
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const initial = await diagram.convert(editor);
  verifyDiagram(initial, "Redis", 0);
  assert.deepEqual(initial.warnings, []);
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
  for (const source of [initial.svg, initial.json]) {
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
      assert.ok(Math.abs(arrowTip(actual) - arrowTip(initial) - 50) < 1);
      const { spec, ops, warnings } = await diagram.sync(editor, edited);
      assert.deepEqual(ops, [
        ["move", "cache", 50, 0],
        ["text", "cache", "Valkey"],
      ]);
      assert.ok(warnings.some((w) => w.includes("api->cache")));
      assert.deepEqual(spec, {
        ...data,
        nodes: { ...data.nodes, cache: { ...data.nodes.cache, x: 455, label: "Valkey" } },
      });
      verifyDiagram(await defineDiagram(spec).convert(editor), "Valkey", 50);
    }
  }
  const changed = JSON.parse(initial.json);
  changed.elements[0].backgroundColor = "#ff0000";
  await assert.rejects(diagram.sync(editor, JSON.stringify(changed)), /backgroundColor/);
});
