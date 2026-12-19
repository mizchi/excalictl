import { openEditor, type Editor, type Operation } from "excalictl";

// @ts-expect-error A move requires both offsets.
export const invalidMove: Operation = ["move", "api", 40];

// @ts-expect-error A placement requires a supported direction.
export const invalidDirection: Operation = ["place", "db", "rigth-of", "api", 80];

export async function change(source: string) {
  const ops = [
    ["move", "api", 40, 0],
    ["text", "db", "PostgreSQL"],
    ["insert", "api->db", "cache", "Redis"],
  ] satisfies readonly Operation[];

  const editor = await openEditor();
  try {
    const { svg } = await editor.patch(source, ops);
    return (await editor.lint(svg)).quality.text.retained;
  } finally {
    await editor.close();
  }
}

export async function verifyOptions(editor: Editor) {
  // @ts-expect-error import is only supported by convert and lint.
  await editor.patch("<svg/>", [], { profile: "import" });
  const result = await editor.patch("<svg/>", []);
  // @ts-expect-error Source-preserving patches return boxes instead of elements.
  return result.elements;
}
