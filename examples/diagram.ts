import { readFileSync } from "node:fs";
import { defineDiagram, openEditor } from "excalictl";

const diagram = defineDiagram({
  nodes: {
    api: { label: "API", x: 140, y: 60 },
    cache: { label: "Redis", x: 405, y: 60, fill: "#a5d8ff" },
    db: { label: "DB", x: 670, y: 60 },
    log: { label: "Log", x: 100, y: 200 },
  },
  edges: [
    ["api", "cache"],
    ["cache", "db"],
    ["api", "log"],
  ],
});

const editor = await openEditor();
try {
  const edited = process.argv[2];
  if (edited) {
    const { spec, warnings } = await diagram.sync(editor, readFileSync(edited, "utf8"));
    for (const message of warnings) console.error(message);
    console.log(JSON.stringify(spec, null, 2));
  } else {
    const { json, warnings } = await diagram.convert(editor);
    for (const message of warnings) console.error(message);
    console.log(json);
  }
} finally {
  await editor.close();
}
