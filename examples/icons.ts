// node examples/icons.ts — SVG 原稿からアイコン付きのスライド用素材を作る。
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openEditor, shapesToSvg, type IconShape, type Shape } from "excalictl";

const out = resolve("test-results/icons");
mkdirSync(out, { recursive: true });
copyFileSync(new URL("./LUCIDE-LICENSE.txt", import.meta.url), join(out, "LUCIDE-LICENSE.txt"));
const editor = await openEditor();
const blue = "#194acb",
  ink = "#152842";
const samples = [
  "user",
  "monitor",
  "smartphone",
  "shopping-cart",
  "server",
  "database",
  "hard-drive",
  "cloud",
  "router",
  "network",
  "workflow",
  "container",
  "file-text",
  "mail",
  "key-round",
  "shield-check",
] as const;
const shape = (id: string, x: number, y: number, name: IconShape["name"], size = 72): IconShape => {
  const icon: IconShape = { type: "icon", id, x, y, name, size };
  if (name.startsWith("lucide:")) icon.stroke = blue;
  return icon;
};

async function save(id: string, shapes: Shape[]) {
  const source = shapesToSvg(shapes);
  const r = await editor.convert(source, { visual: true });
  assert.deepEqual(r.visual?.findings, []);
  const back = await editor.lint(r.svg, { nativeOnly: true, visual: true });
  assert.deepEqual(back.warnings, []);
  assert.deepEqual(back.quality, r.quality);
  writeFileSync(join(out, id + ".source.svg"), source);
  writeFileSync(join(out, id + ".svg"), r.svg);
  writeFileSync(join(out, id + ".excalidraw"), r.json);
  writeFileSync(
    join(out, id + ".json"),
    JSON.stringify({ quality: r.quality, warnings: r.warnings, visual: r.visual }, null, 2),
  );
  console.log(id, r.quality, "変換時の警告は", id + ".json");
  return r;
}

try {
  const architecture: Shape[] = [];
  const nodes = [
    ["web", "lucide:monitor", "注文画面", 0, 125],
    ["api", "lucide:server", "注文 API", 344, 125],
    ["cache", "logos:redis", "Redis", 844, 0],
    ["store", "logos:postgresql", "PostgreSQL", 844, 250],
  ] as const;
  for (const [id, name, label, x, y] of nodes) {
    architecture.push({
      type: "group",
      id: id + "-group",
      children: [
        {
          type: "rectangle",
          id,
          x,
          y,
          width: 194,
          height: 190,
          stroke: "#bdcce4",
          fill: "#f5f8ff",
        },
        shape(id + "-symbol", x + 61, y + 28, name),
        {
          type: "text",
          id: id + "-label",
          x: x + 97,
          y: y + 128,
          text: label,
          textAlign: "center",
          fontSize: 26,
          fill: ink,
        },
      ],
    });
  }
  architecture.push(
    {
      type: "arrow",
      id: "request",
      edge: ["web", "api"],
      points: [
        [200, 220],
        [338, 220],
      ],
      stroke: blue,
      strokeWidth: 3,
    },
    {
      type: "arrow",
      id: "lookup",
      edge: ["api", "cache"],
      points: [
        [544, 186],
        [596, 186],
        [596, 95],
        [838, 95],
      ],
      stroke: blue,
      strokeWidth: 3,
    },
    {
      type: "arrow",
      id: "fallback",
      edge: ["api", "store"],
      points: [
        [544, 254],
        [596, 254],
        [596, 345],
        [838, 345],
      ],
      stroke: "#007367",
      strokeWidth: 3,
    },
    {
      type: "text",
      id: "lookup-label",
      x: 710,
      y: 46,
      text: "まず照会",
      textAlign: "center",
      fontSize: 25,
      fill: blue,
    },
    {
      type: "text",
      id: "fallback-label",
      x: 710,
      y: 298,
      text: "見つからなければ",
      textAlign: "center",
      fontSize: 25,
      fill: "#007367",
    },
  );
  const diagram = await save("architecture", architecture);
  assert.equal(diagram.quality.connections.retained, 3);

  const sheet = await save(
    "lucide",
    samples.flatMap((name, i): Shape[] => {
      const x = (i % 4) * 208 + 100,
        y = Math.floor(i / 4) * 154;
      return [
        shape(name, x - 32, y, `lucide:${name}`, 64),
        {
          type: "text",
          id: name + "-label",
          x,
          y: y + 83,
          text: name,
          textAlign: "center",
          fontSize: 22,
          fill: ink,
        },
      ];
    }),
  );
  const libraryItems = samples.map((id) => ({
    id,
    name: "lucide:" + id,
    status: "unpublished",
    created: 1,
    elements: sheet.elements.filter((e) => e.groupIds.includes(id)),
  }));
  assert.ok(libraryItems.every((item) => item.elements.length));
  writeFileSync(
    join(out, "lucide.excalidrawlib"),
    JSON.stringify({
      type: "excalidrawlib",
      version: 2,
      source: "https://github.com/mizchi/excalictl",
      libraryItems,
    }),
  );
} finally {
  await editor.close();
}
