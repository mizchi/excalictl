import { expect, test } from "vite-plus/test";
import { openEditor, type Scene } from "../src/index.ts";

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

test("文字のない図も描画し、白紙と見える図形を区別する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const rect = (fill: string) =>
    svg(`<rect width="100" height="80" fill="${fill}" stroke="#fff"/>`);
  expect((await editor.lint(rect("#fff"), { visual: true })).visual?.findings[0]?.kind).toBe(
    "degenerate-render",
  );
  expect((await editor.lint(rect("#111"), { visual: true })).visual).toEqual({
    textRuns: 0,
    findings: [],
  });
});

test("画面内でもラベルが接続先の矩形をはみ出したら報告する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const source = svg('<text id="box" x="100" y="60">Label</text>');
  const scene: Scene = JSON.parse((await editor.convert(source, { profile: "compact" })).json);
  scene.elements.find((e) => e.type === "text")!.x += 95;
  const { visual } = await editor.lint(JSON.stringify(scene), { visual: true });
  expect(visual?.findings).toContainEqual(
    expect.objectContaining({ kind: "container-protrusion" }),
  );
});

test("同じ文字が同じ場所にあるときにも両方の ID を返す", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const source = svg(
    '<text id="a" x="40" y="32">text</text><text id="b" x="40" y="32">text</text>',
  );
  expect((await editor.lint(source)).visual).toBeUndefined();
  const { visual } = await editor.lint(source, { visual: true });
  expect(visual?.findings).toContainEqual(
    expect.objectContaining({
      kind: "text-collision",
      selector: "a x b",
    }),
  );
});

test("表示領域の外のピクセルを黒い背景と誤判定せず、見切れを検出する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const source = svg('<text id="name" x="40" y="32">abcdefghijklm</text>');
  const scene: Scene = JSON.parse((await editor.convert(source)).json);
  scene.elements[0].width = 5;
  scene.elements[0].autoResize = false;
  const result = await editor.lint(JSON.stringify(scene), { visual: true });
  expect(result.visual?.findings.map((f) => f.kind)).toEqual(["text-clipped"]);
});

test("背景色を描画して低コントラストを調べ、出力の図には文字を残す", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const label = '<text id="name" x="40" y="32" fill="#eee">Label</text>';
  const dim = await editor.convert(svg(label), { visual: true });
  expect(dim.visual?.findings[0]).toMatchObject({ kind: "low-contrast-text", selector: "name" });
  const dark = await editor.convert(svg('<rect width="140" height="80" fill="#111"/>' + label), {
    visual: true,
  });
  expect(dark.visual).toEqual({ textRuns: 1, findings: [] });
  expect(dark.svg).toContain(">Label</text>");
  expect((await editor.lint(dark.svg, { visual: true })).visual).toEqual(dark.visual);
});
