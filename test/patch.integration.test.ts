import type { Editor, Operation } from "../src/types.ts";
import { test, beforeAll, afterAll } from "vite-plus/test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { defineDiagram, openEditor } from "../src/index.ts";

const root = resolve(import.meta.dirname, "..");
const sample = (name: string) => readFileSync(resolve(root, "examples", name), "utf8");
const wrap = (body: string) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 300">' + body + "</svg>";
const boxes = `<g data-node="api" transform="translate(40 60)"><rect width="120" height="60"/><text x="60" y="35">API</text></g>
<g data-node="db" transform="translate(490 60)"><rect width="120" height="60"/><text x="60" y="35">DB</text></g>
<path data-edge="api->db" stroke="#123" d="M166 90L484 90" marker-end="url(#tip)"/>`;
const source = wrap('<defs><marker id="tip"><path d="M0 0L10 5L0 10Z"/></marker></defs>' + boxes);
const fancy =
  '\uFEFF<?xml version="1.0"?>\r\n' +
  wrap(`<!-- <text id='fake'> -->
<defs><linearGradient id="ink"><stop offset="0" stop-color="#fff"/></linearGradient></defs>
<style>.label { fill: url(#ink); }</style>
<text id='foo' class="label" x = '2' y="8">元&amp;図</text>`).replaceAll("\n", "\r\n") +
  "\r\n";
const ops: Operation[] = [
  ["move", "api", 40, 0],
  ["text", "db", "PostgreSQL"],
  ["insert", "api->db", "cache", "Redis"],
];
let editor: Editor;
beforeAll(async () => {
  editor = await openEditor();
});
afterAll(async () => {
  await editor?.close();
});
const patch: Editor["patch"] = (s, ops, options) => editor.patch(s, ops, options);

test("原本の BOM・CRLF・実体参照・コメント・CSS・グラデーションをそのまま残す", async () => {
  for (const raw of [fancy, source, sample("loop.svg"), sample("loop.compact.svg")]) {
    assert.equal((await patch(raw, [])).svg, raw);
  }
  assert.equal((await patch(fancy, [["text", "foo", "元&図"]])).svg, fancy);
  const a = await patch(fancy, [["text", "foo", "A < B & C"]]);
  assert.equal(a.svg, fancy.replace("元&amp;図", "A &lt; B &amp; C"));
  assert.deepEqual(a.warnings, []);
});

test("移動・改名・挿入をまとめて適用し、両端を接続し直す", async () => {
  const a = await patch(source, ops);
  assert.match(a.svg, /translate\(80 60\)/);
  assert.ok(a.svg.includes("translate(490 60)"));
  assert.deepEqual(a.warnings, []);
  const reloaded = await editor.convert(a.svg);
  const arrows = reloaded.elements.filter((e) => e.type === "arrow");
  assert.deepEqual(
    arrows.map((e) => [e.startBinding?.elementId, e.endBinding?.elementId]),
    [
      ["api", "cache"],
      ["cache", "db"],
    ],
  );
  assert.equal(reloaded.elements.find((e) => e.containerId === "db")!.text, "PostgreSQL");
  assert.ok(reloaded.elements.find((e) => e.id === "cache")!.x > 200);
  assert.equal((await patch(a.svg, [])).svg, a.svg);
});

test("制約は宣言順に依存しない。固定の箱を避け、明示した移動を再配置から守る", async () => {
  const input = wrap(`<rect id="c" data-below="b" data-gap="40" width="80" height="40"/>
<rect id="b" data-right-of="a" data-gap="80" width="100" height="40"/>
<rect id="a" x="10" y="50" width="100" height="40"/>
<rect id="wall" x="190" y="50" width="100" height="40"/>
<path data-edge="a->b"/>`);
  const result = await patch(input, [], { layout: true });
  const node = (r: Awaited<ReturnType<Editor["patch"]>>, id: string) => {
    assert.ok("boxes" in r);
    const b = r.boxes.find((e) => e.id === id);
    assert.ok(b);
    return b;
  };
  assert.equal(node(result, "b").x, 190);
  assert.ok(Math.abs(node(result, "b").y - 50) >= 40);
  assert.equal(node(result, "c").y, node(result, "b").y + 80);
  assert.ok(result.svg.includes('<rect id="wall" x="190" y="50" width="100" height="40"/>'));
  assert.match(result.svg, /marker-end=/);
  assert.equal((await patch(result.svg, [], { layout: true })).svg, result.svg);
  const moved = await patch(result.svg, [["move", "b", 60, 10]]);
  const next = await patch(moved.svg, [["move", "a", -20, 0]]);
  assert.equal(node(next, "b").x, 250);
  assert.equal(node(next, "c").x, 260);
  assert.match(next.svg, /viewBox="-/);
});

test("壊れた操作、危険な入力、循環、同名 ID、複雑なラベルを拒否する", async () => {
  for (const op of [
    ["move", "api", "2", 0],
    ["move", "a", 1, 2],
    ["text", "db", "x", "y"],
    ["insert", "api->db", "db", "box"],
    ["move", "api", 999999, 0],
    ["unknown", "api"],
    ["text", "db", ""],
  ]) {
    // @ts-expect-error JavaScript から型に合わない操作が来ても実行時に拒否する。
    await assert.rejects(patch(source, [op]));
  }
  for (const raw of [
    "<script/>",
    '<g onclick="x"/>',
    '<image href="bad"/>',
    '<style>@import "other.css";</style>',
    "<style>.x { fill:url(https://example.org) }</style>",
    '<rect id="a"/><rect id="a"/>',
  ]) {
    await assert.rejects(patch(wrap(raw), []));
  }
  await assert.rejects(patch(source.replace(">DB<", "><tspan>DB</tspan><"), [["text", "db", "x"]]));
  await assert.rejects(
    patch(
      wrap(
        '<rect id="x" width="30" height="30" data-below="y"/><rect id="y" width="30" height="30" data-below="x"/>',
      ),
      [],
      { layout: true },
    ),
    /循環/,
  );
});

test("ネイティブシーンの編集はラベルと矢印の参照を保持して再読み込みできる", async () => {
  const orig = await editor.convert(source);
  for (const raw of [orig.json, orig.svg]) {
    const noEdit = await patch(raw, []);
    assert.ok("json" in noEdit);
    assert.equal(raw.startsWith("{") ? noEdit.json : noEdit.svg, raw);
    const applied = await patch(raw, ops);
    const scene = await editor.convert(applied.svg);
    assert.deepEqual(scene.warnings, []);
    assert.equal(scene.elements.find((e) => e.id === "api")!.x, 80);
    assert.equal(scene.elements.find((e) => e.containerId === "db")!.text, "PostgreSQL");
    assert.deepEqual(
      scene.elements.filter((e) => e.type === "arrow").map((e) => e.endBinding?.elementId),
      ["cache", "db"],
    );
  }
});

test("CLI は警告時の --strict と既存ファイルを保護し、失敗時に途中結果を書かない", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "excalictl-patch-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [resolve(root, "src/cli.mjs"), ...args], {
      cwd: dir,
      encoding: "utf8",
    });
  const file = (name: string) => resolve(dir, name);
  writeFileSync(file("in.svg"), fancy);
  writeFileSync(file("ops.json"), "[]");
  const empty = run("patch", "in.svg", "ops.json", "copy.svg", "--strict");
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(readFileSync(file("in.svg")), readFileSync(file("copy.svg")));
  writeFileSync(file("in.svg"), source.replace("M166 90L484 90", "M166 90Q280 100 484 90"));
  writeFileSync(file("ops.json"), JSON.stringify(ops));
  const strict = run("patch", "in.svg", "ops.json", "out.svg", "--strict");
  assert.equal(strict.status, 1);
  assert.match(strict.stderr, /WARN.*api->db/);
  assert.equal(existsSync(file("out.svg")), false);
  assert.equal(run("patch", "in.svg", "ops.json", "copy.svg").status, 1);
  assert.equal(readFileSync(file("copy.svg"), "utf8"), fancy);
  const d = "M0 0 Q30 60 90 10";
  writeFileSync(file("curve.svg"), wrap('<path stroke="#123" fill="none" d="' + d + '"/>'));
  const plain = run("convert", "curve.svg", "plain.svg", "--plain");
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(JSON.parse(plain.stdout).fidelity, "approximate");
  assert.match(plain.stderr, /WARN.*編集履歴/);
  const output = readFileSync(file("plain.svg"), "utf8");
  assert.ok(output.includes('d="' + d + '"'));
  assert.ok(!output.includes("payload-start"));
  const rejected = run("convert", "curve.svg", "denied.svg", "--plain", "--strict");
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /--strict/);
  assert.equal(existsSync(file("denied.svg")), false);
  assert.equal(run("convert", "curve.svg", "denied.excalidraw", "--plain").status, 1);
  assert.equal(existsSync(file("denied.excalidraw")), false);
});

test("相対配置の SVG はそのまま変換でき、compact・シーンとも同じ位置になる", async () => {
  const compact =
    '<svg xmlns="http://www.w3.org/2000/svg"><text id="a" x="100" y="60">A</text><text id="b" data-right-of="a" data-gap="80">B</text><path data-edge="a->b"/></svg>';
  const a = await editor.convert(compact, { profile: "compact" });
  const left = a.elements.find((e) => e.id === "a");
  const right = a.elements.find((e) => e.id === "b");
  assert.ok(left && right);
  assert.equal(right.x, left.x + left.width + 80);
  const ops: Operation[] = [
    ["add", "c", "C", "below", "b", 48],
    ["place", "a", "left-of", "b", 110],
  ];
  const b = await patch(a.json, ops);
  assert.ok("elements" in b);
  assert.equal(b.elements.find((e) => e.id === "c")!.y, right.y + right.height + 48);
  assert.equal(b.elements.find((e) => e.id === "a")!.x, left.x - 30);
  const normal = await patch(source, [["add", "c", "C", "below", "api", 48]]);
  const c = await editor.convert(normal.svg);
  assert.equal(c.elements.find((e) => e.id === "c")!.y, 168);
});

test("原本で外部のフォントや入れ子の実行要素を許可しない", async () => {
  await assert.rejects(
    patch(wrap("<style>@font-face {src:url(https://example.org/font)}</style>"), []),
  );
  const image = Buffer.from(wrap("<script/>")).toString("base64");
  await assert.rejects(patch(wrap('<image href="data:image/svg+xml;base64,' + image + '"/>'), []));
});

test("原本と編集後のシーンを照合し、改名と移動だけを原本に戻す", async () => {
  const raw = source.replace("<defs>", "<!-- 編集メモ -->\r\n<defs>");
  const base = await editor.convert(raw);
  assert.equal((await editor.sync(raw, base.svg)).svg, raw);
  const revised = await patch(base.json, [
    ["text", "api", "Web"],
    ["move", "api", 20, 0],
  ]);
  const back = await editor.sync(raw, revised.svg);
  assert.ok(back.svg.includes("<!-- 編集メモ -->\r\n<defs>"));
  assert.ok(back.svg.includes("translate(60 60)"));
  assert.ok(back.svg.includes(">Web</text>"));
  assert.ok("json" in revised);
  const changed = JSON.parse(revised.json);
  changed.elements[0].backgroundColor = "#ffc";
  await assert.rejects(editor.sync(raw, JSON.stringify(changed)), /backgroundColor/);
});

test("同じ定義を共有する箱を別々に編集でき、元の定義を変更しない", async () => {
  const shared = { label: "初期", x: 100, y: 100 };
  const d = defineDiagram({ nodes: { a: shared, b: shared }, edges: [] });
  shared.label = "後からの変更";
  const initial = await d.convert(editor);
  const changed = await patch(initial.json, [d.move("a", 220, 30), d.text("a", "A < B & C")]);
  const { spec } = await d.sync(editor, changed.svg);
  assert.deepEqual(spec.nodes.a, { label: "A < B & C", x: 320, y: 130 });
  assert.deepEqual(spec.nodes.b, { label: "初期", x: 100, y: 100 });
  assert.equal(shared.label, "後からの変更");
  const back = await defineDiagram(spec).convert(editor);
  assert.equal(back.elements.find((e) => e.id === "a.label")?.text, "A < B & C");
});
