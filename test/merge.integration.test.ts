import type { Editor, Scene } from "../src/types.ts";
import { test, beforeAll, afterAll } from "vite-plus/test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { openEditor } from "../src/index.ts";
import { diffScenes, mergeScenes } from "../src/index.ts";

const root = resolve(import.meta.dirname, "..");
const raw = readFileSync(resolve(root, "examples/loop.compact.svg"), "utf8");
let editor: Editor, base: Scene, renamed: Scene;
beforeAll(async () => {
  editor = await openEditor();
  base = JSON.parse((await editor.convert(raw, { profile: "compact" })).json);
  renamed = JSON.parse((await editor.convert(JSON.stringify(base), { text: "fix=修正する" })).json);
});
afterAll(async () => {
  await editor?.close();
});
const get = (s: Scene, id: string) => {
  const element = s.elements.find((e) => e.id === id);
  assert.ok(element, id);
  return element;
};

test("生成時の乱数や時刻を無視し、ラベルと位置の変更を合成する", async () => {
  const other = JSON.parse((await editor.convert(raw, { profile: "compact" })).json);
  assert.deepEqual(diffScenes(base, other), []);
  const human = structuredClone(base);
  for (const id of ["fix", "fix.label"]) get(human, id).x += 50;
  const result = mergeScenes(base, human, renamed);
  assert.equal(get(result, "fix").x, get(base, "fix").x + 50);
  assert.equal(get(result, "fix.label").x, get(renamed, "fix.label").x + 50);
  assert.equal(get(result, "fix.label").text, "修正する");
  assert.deepEqual(diffScenes(base, renamed), [
    { id: "fix.label", field: "text", before: "Fix issues", after: "修正する" },
  ]);
  assert.deepEqual((await editor.convert(JSON.stringify(result))).warnings, []);
});

test("追加・削除、編集との衝突、背景変更を区別する", async () => {
  const human = structuredClone(base);
  human.appState.viewBackgroundColor = "#fff000";
  const id = human.elements.find((e) => e.text === "Pass")!.id;
  human.elements = human.elements.filter((e) => e.id !== id);
  const result = mergeScenes(base, human, renamed);
  assert.equal(
    result.elements.find((e) => e.id === id),
    undefined,
  );
  assert.equal(result.appState.viewBackgroundColor, "#fff000");
  const edited = structuredClone(base);
  get(edited, id).x += 14;
  assert.throws(() => mergeScenes(base, human, edited), /衝突/);
  const enlarged = JSON.parse(
    (
      await editor.convert(
        raw.replace(
          "</svg>",
          '<text id="more" x="100" y="560">次</text><path data-edge="merge->more"/></svg>',
        ),
        { profile: "compact" },
      )
    ).json,
  );
  const next = mergeScenes(base, renamed, enlarged);
  assert.equal(get(next, "merge->more").endBinding?.elementId, "more");
  assert.equal(get(next, "fix.label").text, "修正する");
  await editor.convert(JSON.stringify(next));
});

test("CLI の diff / merge は衝突箇所を返し、衝突時に出力を作らない", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "excalictl-merge-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [resolve(root, "src/cli.mjs"), ...args], {
      cwd: dir,
      encoding: "utf8",
    });
  const human = structuredClone(base);
  get(human, "fix").backgroundColor = "#ccf";
  for (const [name, s] of Object.entries({ base, human, renamed }))
    writeFileSync(resolve(dir, name), JSON.stringify(s));
  const diff = run("diff", "base", "human");
  assert.equal(diff.status, 0, diff.stderr);
  assert.deepEqual(JSON.parse(diff.stdout).changes, [
    { id: "fix", field: "backgroundColor", before: "#ffec99", after: "#ccf" },
  ]);
  const ok = run("merge", "base", "human", "renamed", "combined.svg", "--strict");
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(readFileSync(resolve(dir, "combined.svg"), "utf8").includes("修正する"));
  get(human, "fix.label").text = get(human, "fix.label").originalText = "変更";
  writeFileSync(resolve(dir, "human"), JSON.stringify(human));
  const conflict = run("merge", "base", "human", "renamed", "conflict.svg");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /衝突.*fix.label.*text/);
  assert.equal(existsSync(resolve(dir, "conflict.svg")), false);
});
