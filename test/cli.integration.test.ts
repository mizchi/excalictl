import { test, expect } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { box } from "./diagram.ts";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const cli = resolve(import.meta.dirname, "../src/cli.mjs");
const source =
  '<svg xmlns="http://www.w3.org/2000/svg"><rect id="box" width="100" height="40" fill="#abc"/></svg>';

function run(args: string[], input = "", env = process.env) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
    input,
    env,
    encoding: "utf8",
  });
  const report = JSON.parse(stdout);
  expect(report.schemaVersion).toBe(1);
  expect(status).toBe(report.ok ? 0 : 1);
  expect(Array.isArray(report.warnings)).toBe(true);
  return { report, stderr };
}

test.skipIf(process.platform === "win32")(
  "既定ブラウザには検証済みのシーンを渡し、標準出力や診断には URL を含めない",
  (t) => {
    const dir = mkdtempSync(resolve(tmpdir(), "excalictl-open-"));
    t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const log = resolve(dir, "url");
    const out = resolve(dir, "図 1.excalidraw");
    const env = { ...process.env, PATH: dir + ":" + process.env.PATH, URL_LOG: log };
    writeFileSync(
      resolve(dir, process.platform === "darwin" ? "open" : "xdg-open"),
      '#!/bin/sh\nprintf "%s\\n" "$@" >> "$URL_LOG"\necho "$1" >&2\nexit "${OPEN_STATUS:-0}"\n',
      { mode: 0o700 },
    );
    const urls = () => readFileSync(log, "utf8").trim().split("\n");
    expect(run(["--open"], "", env).report).toMatchObject({ ok: true, opened: "site" });
    expect(urls()).toEqual(["https://excalidraw.com/"]);
    const input =
      '<svg xmlns="http://www.w3.org/2000/svg"><text id="db" x="100" y="70">注文</text></svg>';
    const args = ["convert", "-", out, "--open", "--strict", "--profile", "compact"];
    const { report, stderr } = run(args, input, env);
    expect(report).toMatchObject({ ok: true, opened: "scene", out });
    const prefix = "https://excalidraw.com/#url=data:application/json;base64,";
    expect(urls()).toHaveLength(2);
    expect(urls()[1].startsWith(prefix)).toBe(true);
    const scene = JSON.parse(Buffer.from(urls()[1].slice(prefix.length), "base64").toString());
    expect(scene).toEqual(JSON.parse(readFileSync(out, "utf8")));
    expect(scene.elements[1].text).toBe("注文");
    expect(JSON.stringify(report) + stderr).not.toContain("#url=");
    expect(run(args, input, env).report.error.code).toBe("OUTPUT_EXISTS");
    expect(run(["open", "-", "--strict"], input, env).report.error.code).toBe("STRICT");
    expect(urls()).toHaveLength(2);
    const edited = resolve(dir, "edited.svg");
    const failure = run(["edit", out, edited, "--text", "db=在庫", "--open"], "", {
      ...env,
      OPEN_STATUS: "1",
    });
    expect(failure.report.error.code).toBe("OPEN");
    expect(failure.report.error.message).toContain(edited);
    expect(failure.stderr).not.toContain("#url=");
    expect(existsSync(edited)).toBe(true);
    expect(urls()).toHaveLength(3);
  },
);

test("図の原稿なしで利用可能なアイコン名を検索する", () => {
  expect(run(["icons", "DATABASE"]).report.icons).toContain("lucide:database");
  expect(run(["icons", "logos:redis"]).report.icons).toContain("logos:redis");
  expect(run(["icons", "no-such-name"]).report.icons).toEqual([]);
});

test("一覧の参照名で配置し、素材の情報が失われるときは strict で保存を止める", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "excalictl-library-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const out = resolve(dir, "diagram.svg");
  const library = resolve(dir, "set.excalidrawlib");
  const flags = ["--library", library];
  const line = {
    ...box("line"),
    type: "line",
    points: [
      [0, 0],
      [100, 60],
    ],
    lastCommittedPoint: [100, 60],
  };
  writeFileSync(
    library,
    JSON.stringify({
      type: "excalidrawlib",
      version: 2,
      libraryItems: [
        { id: "abc", name: "DB", elements: [box("r")] },
        { id: "l", name: "線", elements: [line] },
      ],
    }),
  );
  expect(run(["icons", ...flags]).report.icons).toEqual(["lib:abc", "lib:l"]);
  const { report } = run(["icons", "db", ...flags]);
  expect(report.libraryItems).toEqual([{ id: "abc", name: "DB", ref: "lib:abc" }]);
  const input = (ref: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg"><use id="pic" x="0" y="0" data-icon="${ref}"/></svg>`;
  const args = ["convert", "-", out, "--strict", "--visual", ...flags];
  const blocked = run(args, input("lib:線")).report;
  expect(blocked.error.code).toBe("STRICT");
  expect(blocked.warnings.join()).toContain("lastCommittedPoint");
  expect(existsSync(out)).toBe(false);
  const saved = run(args, input(report.icons[0])).report;
  expect(saved).toMatchObject({
    ok: true,
    elements: [{ id: "pic.r", type: "rectangle" }],
    visual: { findings: [] },
  });
  expect(run(["lint", out, "--strict"]).report.quality).toEqual(saved.quality);
});

test("標準入力を検査し、ファイルを作らずに編集可能な要素と ID を返す", () => {
  const { report } = run(["lint", "-"], source);
  expect(report).not.toHaveProperty("visual");
  expect(report).toMatchObject({
    ok: true,
    command: "lint",
    fidelity: "exact",
    warnings: [],
    quality: { editable: 1, total: 1 },
    elements: [{ id: "box", type: "rectangle" }],
  });
});

test("名前付きのアイコンを標準入力から解決し、strict では PNG 化前に保存を止める", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "excalictl-icon-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const out = resolve(dir, "icon.svg");
  const input =
    '<svg xmlns="http://www.w3.org/2000/svg"><use id="db" x="0" y="0" data-icon="logos:postgresql"/></svg>';
  const { report } = run(["convert", "-", out, "--strict"], input);
  expect(report.error.code).toBe("STRICT");
  expect(report.warnings.join()).toMatch(/logos:postgresql.*PNG/);
  expect(existsSync(out)).toBe(false);
});

test("描画後の文字の衝突を報告し、strict では図を保存しない", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "excalictl-visual-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const out = resolve(dir, "review.excalidraw");
  const svg = (x: number) => `<svg xmlns="http://www.w3.org/2000/svg">
    <text id="api" x="120" y="60">Order API</text>
    <text id="db" x="${x}" y="60">Database</text>
  </svg>`;
  const flags = ["--profile", "compact", "--visual"];
  const clean = run(["validate", "-", ...flags, "--strict"], svg(420)).report;
  expect(clean.visual).toEqual({ textRuns: 2, findings: [] });
  expect(clean.ok).toBe(true);
  const bad = run(["lint", "-", ...flags], svg(140)).report;
  expect(bad.ok).toBe(true);
  expect(bad.visual.findings).toContainEqual(
    expect.objectContaining({ kind: "text-collision", selector: expect.stringMatching(/api.*db/) }),
  );
  expect(bad.warnings.join()).toContain("text-collision");
  const strict = run(["convert", "-", out, ...flags, "--strict"], svg(140)).report;
  expect(strict.error.code).toBe("STRICT");
  expect(strict.visual).toEqual(bad.visual);
  expect(existsSync(out)).toBe(false);
});

test("警告による中止と既存ファイルを区別し、警告と出力を保護する", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "excalictl-cli-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const out = resolve(dir, "図 1.excalidraw");
  const args = ["convert", "-", out];
  const svg = source.replace("<svg ", '<svg viewBox="0 0 120 50" ');
  const strict = run([...args, "--strict"], svg);
  expect(strict.report).toMatchObject({ ok: false, command: "convert", error: { code: "STRICT" } });
  expect(strict.report.warnings.join()).toContain("viewBox");
  expect(strict.stderr).toMatch(/WARN .*viewBox/);
  expect(existsSync(out)).toBe(false);
  const { report } = run(args, svg);
  expect(report).toMatchObject({
    ok: true,
    out,
    fidelity: "approximate",
    warnings: strict.report.warnings,
  });
  const saved = readFileSync(out, "utf8");
  expect(run(args, source).report.error.code).toBe("OUTPUT_EXISTS");
  expect(readFileSync(out, "utf8")).toBe(saved);
  expect(run(["diff", out, "-"], saved).report).toMatchObject({
    ok: true,
    command: "diff",
    changes: [],
  });
});

test("標準入力とファイルに同じ入力制限を適用し、失敗時も JSON を一つ返す", () => {
  expect(run(["validate", "-"], "x".repeat(2 * 1024 * 1024 + 1)).report.error.code).toBe("INPUT");
  expect(run(["validate", "-"], "<svg/>").report.error.code).toBe("PROCESSING");
  expect(run(["diff", "-", "-"]).report.error.code).toBe("USAGE");
  expect(run(["validate", "--unknown"]).report.error.code).toBe("USAGE");
  expect(run(["convert", "-", ""], source).report).toMatchObject({
    ok: false,
    error: { code: "USAGE" },
  });
});
