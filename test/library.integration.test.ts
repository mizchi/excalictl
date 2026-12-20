import { expect, test } from "vite-plus/test";
import { openEditor, shapesToSvg } from "../src/index.ts";

const libraryOf = (...libraryItems: unknown[]) =>
  JSON.stringify({ type: "excalidrawlib", version: 2, libraryItems });
const name = '注文 "API" & DB';
const svg = (body: string) => '<svg xmlns="http://www.w3.org/2000/svg">' + body + "</svg>";
const use = '<use id="first" data-icon="lib:pair" x="0" y="0" data-size="368"/>';

test("同じ素材を ID と名前で配置し、文字と矢印を個別に編集できるシーンを作る", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const { elements } = await editor.convert(
    svg(
      '<text id="a" x="0" y="40">A</text><text id="b" x="200" y="40">B</text><path data-edge="a->b"/>',
    ),
    { profile: "compact" },
  );
  const library = libraryOf({ id: "pair", name, elements });
  const first = await editor.convert(svg(use), { library, profile: "compact" });
  expect(first.warnings).toEqual([]);
  expect(first.elements[0]).toMatchObject({ id: "first.a", x: 0, y: 156, width: 168, height: 56 });
  const source = shapesToSvg([
    { type: "rectangle", id: "bg", x: 0, y: 0, width: 600, height: 368 },
    {
      type: "group",
      id: "outer",
      children: [
        { type: "icon", id: "first", name: "lib:pair", x: 0, y: 0, size: 368 },
        { type: "icon", id: "second", name: `lib:${name}`, x: 400, y: 92, size: 184 },
      ],
    },
    { type: "icon", id: "db", name: "lucide:database", x: 640, y: 140 },
  ]);
  const result = await editor.convert(source, { library });
  expect(result.quality).toMatchObject({
    text: { retained: 4, total: 4 },
    connections: { retained: 2, total: 2 },
    images: [],
  });
  expect(result.elements[0].id).toBe("bg");
  expect(result.elements[1].id).toBe("first.a");
  expect(result.elements.at(-1)?.groupIds).toEqual(["db"]);
  expect(result.elements.find((e) => e.id === "second.a")).toMatchObject({
    x: 400,
    y: 170,
    width: 84,
    height: 28,
    groupIds: ["second", "outer"],
  });
  expect(result.elements.find((e) => e.id === "second.a->b")).toMatchObject({
    startBinding: { elementId: "second.a" },
    endBinding: { elementId: "second.b" },
  });
  for (const input of [result.svg, result.json]) {
    const edited = await editor.convert(input, { nativeOnly: true, text: "first.a=X" });
    expect(edited.elements.find((e) => e.containerId === "first.a")?.text).toBe("X");
    expect(edited.elements.find((e) => e.containerId === "second.a")?.text).toBe("A");
    expect(edited.quality).toEqual(result.quality);
  }
});

test("未指定・未知・曖昧な参照は止め、選択した素材だけを検証する", async (t) => {
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  const { elements } = await editor.convert(svg('<rect id="r" width="100" height="100"/>'));
  const bad = {
    id: "bad",
    name: "same",
    elements: [{ ...elements[0], link: "https://example.com" }],
  };
  const good = { id: "pair", name: "same", elements };
  const library = libraryOf(bad, good);
  await expect(editor.convert(svg(use))).rejects.toThrow(/--library/);
  await expect(editor.convert(svg(use), { library: libraryOf(bad) })).rejects.toThrow(
    /見つかりません/,
  );
  await expect(editor.convert(svg(use.replace("pair", "same")), { library })).rejects.toThrow(/ID/);
  await expect(editor.convert(svg(use.replace("pair", "bad")), { library })).rejects.toThrow(
    /link/,
  );
  await expect(
    editor.convert(svg(use + '<rect id="first.r" width="50" height="50"/>'), { library }),
  ).rejects.toThrow(/重複/);
  const result = await editor.convert(svg(use), { library });
  expect(result.elements).toHaveLength(1);
  expect(result.elements[0]).toMatchObject({ id: "first.r", groupIds: ["first"] });
  const grouped = libraryOf({ id: "pair", elements: [{ ...elements[0], groupIds: ["inner"] }] });
  await expect(
    editor.convert(svg(use + use.replace("first", "first.inner")), { library: grouped }),
  ).rejects.toThrow(/重複/);
});
