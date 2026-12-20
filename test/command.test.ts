import { test, expect } from "vite-plus/test";
import { parseCommand, usage } from "../src/command.ts";

test("ローカル版だけを起動して外部サイトを開かない", () => {
  expect(usage).toContain("--local");
  expect(parseCommand(["--local"])).toMatchObject({ command: "open", local: true, open: true });
  expect(parseCommand(["open", "diagram.svg", "--local", "--no-open"])).toMatchObject({
    local: true,
    open: false,
  });
  expect(parseCommand(["convert", "a", "b.svg", "--local"])).toMatchObject({
    local: true,
    open: true,
  });
  expect(parseCommand(["open", "a.svg"])?.local).toBe(false);
  expect(parseCommand(["--local", "--no-open"])?.open).toBe(false);
  for (const args of [
    ["open", "a.svg", "--no-open"],
    ["--open", "--local", "--no-open"],
    ["convert", "a", "b.d2", "--local", "--no-open"],
    ["lint", "a", "--open", "--local"],
    ["patch", "a", "ops", "b.svg", "--local"],
    ["icons", "x", "--local"],
  ])
    expect(() => parseCommand(args)).toThrow(/--local/);
});

test("Excalidraw の起動は明示したときだけ有効にし、シーンのない出力を拒否する", () => {
  expect(usage).toContain("--open");
  expect(parseCommand(["--open"])).toMatchObject({ command: "open", paths: [], open: true });
  expect(parseCommand(["open", "a.svg"])).toMatchObject({ paths: ["a.svg"], open: true });
  expect(parseCommand(["open", "-", "--profile", "compact", "--visual"])?.visual).toBe(true);
  expect(() => parseCommand(["open", "a.svg", "b.svg"])).toThrow();
  expect(parseCommand(["convert", "a", "b.svg"])?.open).toBe(false);
  for (const args of [
    ["convert", "a", "b.svg", "--visual", "--strict"],
    ["edit", "a", "b.excalidraw", "--text", "x=y"],
    ["merge", "a", "b", "c", "d.excalidraw"],
    ["lint", "-"],
    ["validate", "-"],
  ])
    expect(parseCommand([...args, "--open"])?.open).toBe(true);
  for (const args of [
    ["convert", "a", "b.svg", "--plain"],
    ["convert", "a", "b.d2"],
    ["diff", "a", "b"],
    ["layout", "a", "b.svg"],
    ["patch", "a", "ops", "b.svg"],
    ["sync", "a", "b", "c.svg"],
    ["icons", "abc"],
    ["--strict"],
    ["--library", "set.excalidrawlib"],
  ])
    expect(() => parseCommand([...args, "--open"])).toThrow(/--open/);
});

test("ライブラリの全件表示・検索と SVG の参照にローカルファイルを一つ指定できる", () => {
  const flags = ["--library", "set.excalidrawlib"];
  expect(usage).toMatch(/--library .*lib:ID/);
  expect(usage).toContain("--visual");
  expect(() => parseCommand(["lint", "a", ...flags, ...flags])).toThrow(/--library/);
  expect(parseCommand(["icons", ...flags])).toMatchObject({ library: flags[1], paths: [] });
  expect(parseCommand(["icons", "abc", ...flags])).toMatchObject({
    library: flags[1],
    paths: ["abc"],
  });
  expect(parseCommand(["convert", "-", "out.svg", ...flags])?.library).toBe(flags[1]);
  for (const args of [
    ["lint", ...flags],
    ["icons", "a", "b", ...flags],
    ["icons", ...flags, "--visual"],
    ["icons", "--library", ""],
    ["lint", "a", "--library", "-"],
    ["diff", "a", "b", ...flags],
  ])
    expect(() => parseCommand(args)).toThrow();
});

test("標準入力と出力先を区別し、コマンド固有の引数を渡す", () => {
  expect(parseCommand(["help"])).toBeUndefined();
  expect(parseCommand(["icons", "database"])).toMatchObject({
    command: "icons",
    paths: ["database"],
  });
  expect(() => parseCommand(["icons"])).toThrow(/icons QUERY/);
  expect(() => parseCommand(["icons", "a", "b"])).toThrow();
  for (const flags of [
    ["--visual"],
    ["--strict"],
    ["--profile", "compact"],
    ["--plain"],
    ["--text", "id=test"],
  ])
    expect(() => parseCommand(["icons", "cache", ...flags])).toThrow();
  expect(parseCommand(["convert", "--help"])).toBeUndefined();
  for (const command of ["validate", "lint"])
    expect(parseCommand([command, "-", "--profile", "compact", "--strict"])).toMatchObject({
      command,
      paths: ["-"],
      profile: "compact",
      strict: true,
      out: undefined,
      editing: false,
      compare: false,
    });
  expect(parseCommand(["validate", "--", "--help"])).toMatchObject({ paths: ["--help"] });
  expect(
    parseCommand(["convert", "-", "図 1.svg", "--plain", "--profile", "import"]),
  ).toMatchObject({
    paths: ["-"],
    out: "図 1.svg",
    profile: "import",
    plain: true,
  });
  for (const graph of ["mmd", "d2"])
    expect(parseCommand(["convert", "a.excalidraw", "out." + graph])?.graph).toBe(graph);
  expect(parseCommand(["edit", "a.svg", "b.excalidraw", "--text", "box=A & B"])).toMatchObject({
    text: "box=A & B",
    paths: ["a.svg"],
    out: "b.excalidraw",
  });
  for (const [command, ...paths] of [
    ["patch", "a.svg", "-"],
    ["layout", "a.svg"],
    ["sync", "a.svg", "b.excalidraw"],
  ])
    expect(parseCommand([command, ...paths, "out.svg"])).toMatchObject({
      editing: true,
      paths,
      out: "out.svg",
    });
  expect(parseCommand(["diff", "left", "right"])).toMatchObject({
    compare: true,
    paths: ["left", "right"],
    out: undefined,
  });
  expect(parseCommand(["merge", "base", "left", "right", "out.svg"])).toMatchObject({
    compare: true,
    paths: ["base", "left", "right"],
    out: "out.svg",
  });
});

test("ファイルの読み込みやブラウザ起動の前に不正な組み合わせを拒否する", () => {
  expect(parseCommand(["lint", "a", "--visual"])?.visual).toBe(true);
  for (const args of [
    ["convert", "a", "b.svg", "--plain"],
    ["convert", "a", "b.mmd"],
    ["patch", "a", "ops", "b.svg"],
    ["diff", "a", "b"],
  ])
    expect(() => parseCommand([...args, "--visual"])).toThrow(/--visual/);
  expect(() => parseCommand([])).toThrow(/lint IN/);
  expect(() => parseCommand(["constructor"])).toThrow(/未対応のコマンド constructor/);
  expect(() => parseCommand(["lint", "a", "--plain"])).toThrow(/--plain/);
  expect(() => parseCommand(["diff", "-", "-"])).toThrow(/標準入力/);
  expect(() => parseCommand(["convert", "a", "-"])).toThrow(/出力は/);
  for (const args of [
    ["lint"],
    ["lint", "a", "b"],
    ["validate", "a", "--profile", "other"],
    ["validate", "a", "--text", "x=y"],
    ["edit", "a", "b.svg"],
    ["edit", "a", "b.d2", "--text", "x=y"],
    ["diff", "a", "b", "--profile", "compact"],
    ["merge", "a", "b", "c", "d.svg", "--profile", "import"],
    ["convert", "a", ""],
    ["convert", "a", "badXsvg"],
    ["convert", "a", "a.svg.tmp"],
    ["convert", "a", "notd2"],
    ["convert", "a", "a.mmd.tmp"],
    ["convert", "a", "b.excalidraw", "--plain"],
    ["patch", "a", "b", "c.svg", "--profile", "import"],
    ["layout", "a", "b.svg", "--plain"],
  ])
    expect(() => parseCommand(args), args.join(" ")).toThrow();
});
