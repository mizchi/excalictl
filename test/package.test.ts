import { execFileSync } from "node:child_process";
import { expect, test } from "vite-plus/test";

test("npm パッケージに英日両方のガイドとエージェント用スキルが入る", () => {
  const manifest = execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  // npm 11 は配列、npm 12 はパッケージ名をキーにしたオブジェクトを返す。
  const [pkg] = Object.values<{ files: { path: string }[] }>(JSON.parse(manifest));
  const files = pkg.files.map((file) => file.path);
  for (const page of ["README", "CONTRIBUTING", "docs/cli", "docs/examples", "docs/api"]) {
    expect(files).toContain(`${page}.md`);
    expect(files).toContain(`${page}.ja.md`);
  }
  expect(files).toContain("docs/images/excalictl.png");
  expect(files).toContain("docs/images/local-preview.png");
  expect(files).toContain("skills/excalictl/SKILL.md");
  expect(files).toContain("skills/excalictl/agents/openai.yaml");
});
