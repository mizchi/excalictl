import { parseArgs } from "node:util";
import { check } from "./scene.ts";

export const usage =
  "icons QUERY | " +
  "lint IN | validate IN | convert IN OUT [--plain] | edit IN OUT --text ID=TEXT | diff BASE NEXT | merge BASE LEFT RIGHT OUT | patch IN OPS.json OUT | layout IN OUT.svg | sync ORIGINAL.svg EDITED OUT.svg [--profile compact|import] [--strict]\n--visual: lint / validate / convert / edit で Excalidraw の描画結果を検査する";

const arity = {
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
      text: { type: "string" },
      strict: { type: "boolean" },
      profile: { type: "string" },
      plain: { type: "boolean" },
      visual: { type: "boolean" },
    },
  });
  const [command, ...paths] = positionals;
  if (values.help || command === "help") return;
  check(isCommand(command), command ? "未対応のコマンド " + command : usage);
  check(command !== "icons" || Object.keys(values).length === 0, usage);
  const editing = ["patch", "layout", "sync"].includes(command);
  const compare = command === "diff" || command === "merge";
  check(
    paths.length === arity[command] &&
      paths.every(Boolean) &&
      !(compare && values.profile !== undefined) &&
      (command === "edit") === (values.text !== undefined),
    usage,
  );
  const out = ["convert", "edit", "merge"].includes(command) || editing ? paths.pop() : undefined;
  const graph = command === "convert" ? out?.match(/\.(mmd|d2)$/)?.[1] : undefined;
  check(
    !values.visual || !(compare || editing || graph || values.plain),
    "--visual は lint / validate / convert / edit の Excalidraw 出力にだけ指定できます",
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
    paths,
    out,
    graph,
    editing,
    compare,
    text,
    profile,
    strict: values.strict,
    plain: values.plain,
    visual: values.visual,
  };
}
