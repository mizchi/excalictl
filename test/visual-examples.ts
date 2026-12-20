import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { openEditor } from "excalictl";

const dir = resolve("test-results/visual");
mkdirSync(dir, { recursive: true });
const files = readdirSync("examples", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".svg"))
  .sort();
if (!files.length) throw new Error("検査する SVG がありません");

// 原稿と SDK の出力を個別の画像として読み、定義の ID が図をまたいで衝突するのを防ぐ。
function figure(title: string, svg: string) {
  const uri = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  return `<figure><figcaption>${title}</figcaption><img alt="${title}" src="${uri}"></figure>`;
}
const sections: string[] = [];
const editor = await openEditor();
try {
  for (const file of files) {
    const source = readFileSync(resolve("examples", file), "utf8");
    const profile = file.endsWith(".compact.svg") ? "compact" : undefined;
    const { svg, visual } = await editor.convert(source, { profile, visual: true });
    if (!visual) throw new Error(file + ": 描画検査の結果がありません");
    console.log(file, visual.textRuns, "text runs,", visual.findings.length, "findings");
    if (visual.findings.length) {
      console.error(visual.findings);
      process.exitCode = 1;
    }
    const name = file.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
    const before = profile ? "" : figure("SVG 原稿", source);
    sections.push(
      `<section><h2>${name}</h2><div>${before}${figure("Excalidraw", svg)}</div></section>`,
    );
  }
} finally {
  await editor.close();
}

const html = resolve(dir, "index.html");
writeFileSync(
  html,
  `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>excalictl 描画比較</title>
<style>
  body { margin: 16px; background: #f1f5f9; color: #172554; font: 16px system-ui }
  h1 { font-size: 22px } h2 { font: 16px monospace; margin: 24px 0 8px }
  div { display: grid; gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr)) }
  figure { margin: 0; padding: 12px; background: white }
  img { display: block; width: 100%; margin: 8px auto 0 }
  @media (max-width: 760px) { div { grid-template-columns: 1fr } }
</style><h1>excalictl 描画比較</h1>${sections.join("\n")}</html>`,
);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(html).href);
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.screenshot({ path: resolve(dir, `gallery-${width}.png`), fullPage: true });
  }
} finally {
  await browser.close();
}
