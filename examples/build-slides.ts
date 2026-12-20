// node examples/build-slides.ts [出力ディレクトリ]
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Page } from "playwright";
import { openEditor, shapesToSvg } from "excalictl";
import { compactDecision, slides, type Slide } from "./slides.ts";

const out = resolve(process.argv[2] ?? "test-results/slides");
for (const name of ["figures", "source", "scenes", "png"]) {
  mkdirSync(join(out, name), { recursive: true });
}

function markdown({ heading, body, alt, id }: Slide) {
  return ["## " + heading, ...(body ?? []), "![" + alt + "](figures/" + id + ".svg)"].join("\n\n");
}

function deck(name: string, title: string, pages: Slide[]) {
  const front = "---\ntitle: " + title + "\nlang: ja\n---\n\n";
  writeFileSync(join(out, name + ".md"), front + pages.map(markdown).join("\n\n---\n\n") + "\n");
}

async function measure(page: Page, id: string, svg: string) {
  const uri = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  await page.setContent(
    '<body style="margin:0"><img style="display:block" src="' + uri + '"></body>',
  );
  const size = await page.evaluate(async (markup) => {
    await document.images[0].decode();
    // この例では SDK の text に拡大・縮小がない。viewBox と画像枠で文字サイズが決まる。
    const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
    const [, , width, height] = doc.documentElement.getAttribute("viewBox")!.split(" ").map(Number);
    const min = Math.min(
      ...[...doc.querySelectorAll("text")].map((t) => parseFloat(t.getAttribute("font-size")!)),
    );
    // explainer 1280×720、見出し 1 行、図 1 個。画像枠は小数点以下切り捨て。
    const fit = (w: number) => Math.floor(min * Math.min(w / width, 516 / height) * 10) / 10;
    return { full: fit(1136), split: fit(574) };
  }, svg);
  await page.locator("img").screenshot({ path: join(out, "png", id + ".png") });
  return size;
}

const report = [];
const patterns = [...slides, compactDecision];
const editor = await openEditor();
try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    for (const { id, pattern, body, shapes } of patterns) {
      const source = shapesToSvg(shapes);
      const { svg, json, quality, visual, warnings } = await editor.convert(source, {
        visual: true,
      });
      assert.equal(quality.editable, quality.total, id);
      assert.deepEqual(visual?.findings, [], id);
      const back = await editor.convert(svg, { nativeOnly: true, visual: true });
      assert.deepEqual(back.quality, quality, id);
      assert.deepEqual(back.warnings, [], id);
      writeFileSync(join(out, "source", id + ".svg"), source);
      writeFileSync(join(out, "figures", id + ".svg"), svg);
      writeFileSync(join(out, "scenes", id + ".excalidraw"), json);
      const minFontPx = await measure(page, id, svg);
      const layout = body ? "split" : "full";
      console.log(
        id,
        layout,
        minFontPx,
        quality.editable,
        "editable,",
        warnings.length,
        "import warnings",
      );
      assert.ok(
        Number.isFinite(minFontPx[layout]) && minFontPx[layout] >= 20,
        id + ": 配置後に 20px 未満の文字があります",
      );
      report.push({ id, pattern, layout, minFontPx, quality, visual, warnings });
    }
  } finally {
    await browser.close();
  }
} finally {
  await editor.close();
}
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n");
deck("deck", "注文画面の改善案　／　架空の設計レビュー", slides);
// 比較用の最初のページだけは意図的に横長の図を右側に縮小する。
const wide = slides.find((s) => s.id === "decision")!;
deck("fit", "本文横での分岐図の比較", [
  {
    ...wide,
    body: compactDecision.body,
    heading: "横長の分岐図を本文の横に置くと、文字まで小さくなる",
  },
  { ...compactDecision, heading: "分岐の向きを縦に変えると、同じ幅でも文字を大きくできる" },
]);
console.log("変換時の警告と配置別の文字サイズは", join(out, "report.json"));

// file:// でもリンク先に遷移せず、名前と拡張子を付けて保存できるようにする。
const data = (path: string, type: string) =>
  "data:" + type + ";base64," + readFileSync(join(out, path)).toString("base64");
const entries = report.map(
  ({ id, pattern, minFontPx: { full, split } }, i) => `
  <article>
    <h2><span>${String(i + 1).padStart(2, "0")}</span> ${pattern}</h2>
    <img src="${data("figures/" + id + ".svg", "image/svg+xml")}" alt="${patterns[i].alt}">
    <p>全幅 ${full} px　<strong class="${split < 20 ? "small" : ""}">本文横 ${split} px</strong></p>
    <div><a download="${id}.svg" href="${data("figures/" + id + ".svg", "image/svg+xml")}">SVG</a>
    <a download="${id}.excalidraw" href="${data("scenes/" + id + ".excalidraw", "application/octet-stream")}">Excalidraw</a>
    <a download="${id}.png" href="${data("png/" + id + ".png", "image/png")}">PNG</a></div>
  </article>`,
);
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>スライドの図を選ぶ | excalictl</title>
<style>
  body{max-width:1152px;margin:auto;padding:32px 20px;color:#152842;font:16px/1.6 system-ui}
  h1{font-size:clamp(26px,4vw,38px);margin:0} h2{font-size:20px;margin:14px 0}
  main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:32px;margin-top:32px}
  article{border-top:2px solid #152842} span{margin-right:12px;font:17px monospace;color:#194acb}
  img{display:block;width:100%;height:clamp(190px,52vw,260px);object-fit:contain}
  p{margin:12px 0;color:#485d76} strong{color:#007367} .small{color:#a34415}
  a{color:#194acb;text-underline-offset:4px} div{display:flex;gap:24px;flex-wrap:wrap}
</style>
<header><h1>スライドの図を選ぶ</h1>
<p>1280×720 のスライドに置いたときの最小文字サイズを示します。本文横で 20 px を下回る図は全幅がおすすめです。</p>
<p>SVG と Excalidraw は再編集できます。数値は架空の例です。<a download="report.json" href="${data("report.json", "application/json")}">変換時の警告と検査結果</a></p></header>
<main>${entries.join("\n")}</main></html>`,
);
console.log("作図例の一覧は", join(out, "index.html"));
