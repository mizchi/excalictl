import { parseArgs } from "node:util";
import { check } from "./scene.ts";

export const usage =
  "open [IN] | icons QUERY | icons [QUERY] --library FILE.excalidrawlib | " +
  "lint IN | validate IN | convert IN OUT [--plain] | edit IN OUT --text ID=TEXT | diff BASE NEXT | merge BASE LEFT RIGHT OUT | patch IN OPS.json OUT | layout IN OUT.svg | sync ORIGINAL.svg EDITED OUT.svg [--profile compact|import] [--strict]\n" +
  "--library FILE.excalidrawlib で SVG 原稿の lib:ID または lib:名前 を解決する\n" +
  "--open 単独で https://excalidraw.com/ を開く。変換・検査時は図を URL の # 以降に含めて開く\n" +
  "--local [--no-open] でローカル版を起動する。--no-open ならブラウザを起動せず URL を返す\n" +
  "--visual: open / lint / validate / convert / edit で Excalidraw の描画結果を検査する";

const arity = {
  open: 1,
  icons: 1,
  lint: 1,
  validate: 1,
  convert: 2,
  edit: 2,
  diff: 2,
  merge: 4,
  patch: 3,
  layout: 2,
  sync: 3,
};
export type Command = keyof typeof arity;
const isCommand = (name: string): name is Command => Object.hasOwn(arity, name);

export function parseCommand(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: "boolean" },
      open: { type: "boolean" },
      local: { type: "boolean" },
      "no-open": { type: "boolean" },
      text: { type: "string" },
      strict: { type: "boolean" },
      profile: { type: "string" },
      plain: { type: "boolean" },
      visual: { type: "boolean" },
      library: { type: "string", multiple: true },
    },
  });
  const local = values.local === true;
  const [command = values.open || local ? "open" : "", ...paths] = positionals;
  if (values.help || command === "help") return;
  check(isCommand(command), command ? "未対応のコマンド " + command : usage);
  check(command !== "icons" || Object.keys(values).every((k) => k === "library"), usage);
  const editing = ["patch", "layout", "sync"].includes(command);
  const compare = command === "diff" || command === "merge";
  const site = command === "open" && paths.length === 0;
  check(
    !site || Object.keys(values).every((key) => ["open", "local", "no-open"].includes(key)),
    usage,
  );
  check(!values["no-open"] || local, "--no-open は --local と併用してください");
  check(!local || !values.open, "--open と --local は同時に指定できません");
  const library = values.library?.[0];
  check(
    !values.library || (!compare && values.library.length === 1 && library && library !== "-"),
    "--library にはローカルファイルを 1 つ指定してください。diff / merge では使えません",
  );
  check(
    (site ||
      paths.length === arity[command] ||
      (command === "icons" && library && paths.length === 0)) &&
      paths.every(Boolean) &&
      !(compare && values.profile !== undefined) &&
      (command === "edit") === (values.text !== undefined),
    usage,
  );
  const out = ["convert", "edit", "merge"].includes(command) || editing ? paths.pop() : undefined;
  const graph = command === "convert" ? out?.match(/\.(mmd|d2)$/)?.[1] : undefined;
  const open = local ? !values["no-open"] : command === "open" || values.open === true;
  check(
    !(open || local) || (!editing && command !== "diff" && !graph && !values.plain),
    "--open / --local は open / lint / validate / convert / edit / merge のシーンに指定できます",
  );
  check(
    !values.visual || !(compare || editing || graph || values.plain),
    "--visual は open / lint / validate / convert / edit の Excalidraw 出力にだけ指定できます",
  );
  check(
    !values.plain || (command === "convert" && out?.endsWith(".svg")),
    "--plain は convert IN OUT.svg のみ指定できます",
  );
  if (out)
    check(
      graph || /\.(?:svg|excalidraw)$/.test(out),
      "出力は .svg または .excalidraw、convert の場合は .mmd / .d2 も指定できます",
    );
  const { profile, text } = values;
  check(
    profile === undefined || profile === "compact" || (!editing && profile === "import"),
    usage,
  );
  check(paths.filter((p) => p === "-").length <= 1, "標準入力は 1 回だけ指定できます");
  return {
    command,
    open,
    local,
    paths,
    out,
    graph,
    editing,
    compare,
    text,
    profile,
    library,
    strict: values.strict,
    plain: values.plain,
    visual: values.visual,
  };
}
