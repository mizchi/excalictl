import { createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  Excalidraw,
  hashElementsVersion,
  loadFromBlob,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { LocalDocument, LocalExport } from "./local.ts";

const byId = (id: string) => document.getElementById(id)!;
const status = byId("status");
const jsonButton = document.querySelector<HTMLButtonElement>("#json")!;
const svgButton = document.querySelector<HTMLButtonElement>("#svg")!;

function notice(lines: string[], error = false) {
  const details = document.querySelector("details")!;
  details.hidden = !lines.length;
  details.open = error;
  byId("backup").hidden = !error;
  document.querySelector("summary")!.textContent = error
    ? "保存できませんでした"
    : "警告 " + lines.length + " 件";
  byId("messages").textContent = lines.join("\n");
}

async function start() {
  const doc: LocalDocument = await (await fetch("document")).json();
  const data = doc.json
    ? await loadFromBlob(
        new Blob([doc.json], { type: "application/vnd.excalidraw+json" }),
        null,
        null,
      )
    : null;
  document.title = doc.name + " · excalictl";
  byId("name").textContent = doc.name;
  notice(doc.warnings);
  let api: ExcalidrawImperativeAPI;
  let saved: string | undefined;
  let current: string;
  let busy = false;
  let viewing = !!data;
  function fit() {
    if (viewing && api?.getSceneElements().length)
      api.scrollToContent(api.getSceneElements(), { fitToContent: true, viewportZoomFactor: 0.8 });
  }
  new ResizeObserver(() => requestAnimationFrame(fit)).observe(byId("app"));
  function refresh() {
    byId("dirty").textContent = current === saved ? "" : "未保存";
    jsonButton.disabled = svgButton.disabled = busy || !api?.getSceneElements().length;
  }
  window.addEventListener("beforeunload", (event) => {
    if (current !== saved) event.preventDefault();
  });
  const props: ExcalidrawProps = {
    initialData: data,
    langCode: "ja-JP",
    aiEnabled: false,
    validateEmbeddable: false,
    onLinkOpen: (_, event) => event.preventDefault(),
    UIOptions: { canvasActions: { saveToActiveFile: false, export: false, saveAsImage: false } },
    excalidrawAPI: (instance) => {
      api = instance;
    },
    onChange: (elements, state) => {
      if (!api) return;
      const visible = api.getSceneElements();
      current = hashElementsVersion(elements) + "|" + state.viewBackgroundColor;
      if (saved === undefined) {
        if (data && !visible.length) return;
        saved = current;
        status.textContent = "";
        requestAnimationFrame(fit);
      }
      byId("count").textContent = visible.length + " 要素";
      refresh();
    },
  };
  const root = createRoot(byId("app"));
  function mode(preview: boolean) {
    viewing = preview;
    requestAnimationFrame(fit);
    byId("preview").setAttribute("aria-pressed", String(preview));
    byId("edit").setAttribute("aria-pressed", String(!preview));
    root.render(
      createElement(Excalidraw, { ...props, viewModeEnabled: preview, zenModeEnabled: preview }),
    );
  }
  byId("preview").onclick = () => mode(true);
  byId("edit").onclick = () => mode(false);
  mode(!!data);

  function snapshot() {
    // SDK は再読み込み時に空の逆参照を [] に統一する。
    const elements: readonly ExcalidrawElement[] = api.getSceneElements();
    return serializeAsJSON(
      elements.map((e) => (e.boundElements == null ? { ...e, boundElements: [] } : e)),
      api.getAppState(),
      api.getFiles(),
      "local",
    );
  }
  function download(
    content: string,
    suffix: "edited.svg" | "edited.excalidraw" | "backup.excalidraw",
  ) {
    const file = new Blob([content], {
      type: suffix.endsWith("svg") ? "image/svg+xml" : "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = doc.name.replace(/\.(svg|excalidraw)$/i, "") + "." + suffix;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    status.textContent = "ダウンロードを開始しました";
  }
  byId("backup").onclick = () => download(snapshot(), "backup.excalidraw");

  async function save(format: "svg" | "excalidraw") {
    if (busy || !api?.getSceneElements().length) return;
    busy = true;
    refresh();
    status.textContent = "検証中…";
    try {
      const version = current;
      const response = await fetch("export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: snapshot(),
      });
      const result: LocalExport = await response.json();
      if ("error" in result) throw new Error(result.error);
      notice([...doc.warnings, ...result.warnings]);
      if (
        result.warnings.length &&
        !window.confirm(result.warnings.join("\n") + "\n保存を続けますか？")
      ) {
        status.textContent = "保存を中止しました";
        return;
      }
      if (format === "svg") download(result.svg, "edited.svg");
      else download(result.json, "edited.excalidraw");
      saved = version;
    } catch (err) {
      notice(
        [
          err instanceof Error ? err.message : String(err),
          "退避した .excalidraw は excalictl で再読込できない場合があります。",
        ],
        true,
      );
      status.textContent = "保存を中止しました";
    } finally {
      busy = false;
      refresh();
    }
  }
  jsonButton.onclick = () => save("excalidraw");
  svgButton.onclick = () => save("svg");
  window.addEventListener(
    "keydown",
    (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
        requestAnimationFrame(() => void save("excalidraw"));
      }
    },
    true,
  );
}
start().catch((err) => {
  status.textContent = "読み込めませんでした。" + String(err);
});
