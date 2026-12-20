import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { expect, test } from "vite-plus/test";
import { openEditor } from "../src/index.ts";
import { serveLocal } from "../src/local.ts";
import type { CliReport } from "../src/cli.ts";

const source =
  '<svg xmlns="http://www.w3.org/2000/svg"><text id="a" x="120" y="100">API</text><text id="b" x="360" y="100">DB</text><path data-edge="a->b"/></svg>';

test("ローカルでプレビューから編集し、SVG と JSON を再読込して原稿に同期する", async (t) => {
  const child = spawn(
    process.execPath,
    [
      resolve(import.meta.dirname, "../src/cli.mjs"),
      "open",
      "-",
      "--profile",
      "compact",
      "--local",
      "--no-open",
      "--strict",
    ],
    { stdio: "pipe" },
  );
  t.onTestFinished(() => {
    child.kill();
  });
  child.stdin.end(source);
  let output = "";
  for await (const chunk of child.stdout) {
    output += chunk;
    if (output.endsWith("\n")) break;
  }
  const report: CliReport = JSON.parse(output);
  if (!report.ok || !("localUrl" in report)) throw new Error(output);
  const url = report.localUrl;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[\w-]+\/$/);
  expect(report.opened).toBeUndefined();
  const browser = await chromium.launch();
  t.onTestFinished(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const external: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route("**/*", (r) => {
    if (r.request().url().startsWith(url)) return r.continue();
    external.push(r.request().url());
    return r.abort();
  });
  await page.goto(url);
  await page.getByText("5 要素", { exact: true }).waitFor();
  const preview = page.getByRole("button", { name: "プレビュー", exact: true });
  expect(await preview.getAttribute("aria-pressed")).toBe("true");
  await page.getByRole("button", { name: "編集", exact: true }).click();
  const canvas = await page.locator("#app").boundingBox();
  if (!canvas) throw new Error("図がありません");
  await page.mouse.dblclick(canvas.x + canvas.width / 2 + 120, canvas.y + canvas.height / 2);
  const field = page.locator("textarea:visible");
  expect(await field.inputValue()).toBe("DB");
  await field.fill("在庫");
  await page.keyboard.press("Escape");
  await page.getByText("未保存", { exact: true }).waitFor();
  await preview.click();
  const editor = await openEditor();
  t.onTestFinished(() => editor.close());
  for (const [button, ext] of [
    ["SVG 保存", "svg"],
    [".excalidraw 保存", "excalidraw"],
  ]) {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: button, exact: true }).click(),
    ]);
    expect(file.suggestedFilename()).toBe("diagram.edited." + ext);
    const content = readFileSync(await file.path(), "utf8");
    const result = await editor.convert(content, { nativeOnly: true });
    expect(result.elements.find((e) => e.containerId === "b")?.text).toBe("在庫");
    expect(result.quality.connections).toEqual({ retained: 1, total: 1 });
    expect((await editor.sync(source, content, { profile: "compact" })).ops).toEqual([
      ["text", "b", "在庫"],
    ]);
  }
  expect(await page.getByText("未保存", { exact: true }).count()).toBe(0);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);

  // CLI を先に止めても、開いているブラウザの編集内容を退避できる。
  const stopped = once(child, "exit");
  child.kill();
  await stopped;
  await page.getByRole("button", { name: ".excalidraw 保存" }).click();
  const backup = page.getByRole("button", { name: "未検証のコピーを退避" });
  await backup.waitFor();
  const [file] = await Promise.all([page.waitForEvent("download"), backup.click()]);
  expect(file.suggestedFilename()).toBe("diagram.backup.excalidraw");
  const content = readFileSync(await file.path(), "utf8");
  expect((await editor.convert(content)).elements.find((e) => e.containerId === "b")?.text).toBe(
    "在庫",
  );
});

test("セッションの範囲を超える読み込みと別オリジンからの保存を拒否する", async (t) => {
  const local = await serveLocal({ name: "blank", warnings: [] });
  t.onTestFinished(() => local.close());
  const { origin } = new URL(local.url);
  expect((await fetch(origin + "/document")).status).toBe(404);
  expect((await fetch(local.url + "package.json")).status).toBe(404);
  const doc = await fetch(local.url + "document");
  expect(doc.headers.get("cache-control")).toBe("no-store");
  expect(await doc.json()).toEqual({ name: "blank", warnings: [] });
  const post = (from: string, body: string) =>
    fetch(local.url + "export", {
      method: "POST",
      headers: { Origin: from, "Content-Type": "application/json" },
      body,
    });
  expect((await post("https://example.com", "{}")).status).toBe(404);
  expect((await post(origin, source)).status).toBe(422);
  const failed = await post(origin, "{}");
  expect(failed.status).toBe(422);
  expect(await failed.json()).toHaveProperty("error");
});
