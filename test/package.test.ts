import { execFileSync } from "node:child_process";
import { expect, test } from "vite-plus/test";

test("npm パッケージに excalictl スキルと Codex の表示設定が入る", () => {
  const manifest = execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  // npm 11 は配列、npm 12 はパッケージ名をキーにしたオブジェクトを返す。
  const [pkg] = Object.values<{ files: { path: string }[] }>(JSON.parse(manifest));
  const files = pkg.files.map((file) => file.path);
  expect(files).toContain("skills/excalictl/SKILL.md");
  expect(files).toContain("skills/excalictl/agents/openai.yaml");
});
