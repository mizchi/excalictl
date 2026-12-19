// Chromium で実行する。excalictl を介さず Excalidraw 自身で開いて保存する。
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  Excalidraw,
  exportToSvg,
  loadFromBlob,
  sceneCoordsToViewportCoords,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

let editor: ExcalidrawImperativeAPI;

export async function mount(source: string) {
  const type = source.startsWith("{") ? "application/vnd.excalidraw+json" : "image/svg+xml";
  const data = await loadFromBlob(new Blob([source], { type }), null, null);
  createRoot(document.getElementById("app")!).render(
    createElement(Excalidraw, {
      initialData: { ...data, appState: { ...data.appState, scrollX: 280, scrollY: 250 } },
      excalidrawAPI: (api: ExcalidrawImperativeAPI) => {
        editor = api;
      },
    }),
  );
}

export function element(id: string) {
  const elements: readonly ExcalidrawElement[] | undefined = editor?.getSceneElements();
  return elements?.find((e) => e.id === id);
}

export function center(id: string) {
  const el = element(id)!;
  return sceneCoordsToViewportCoords(
    {
      sceneX: el.x + el.width / 2,
      sceneY: el.y + el.height / 2,
    },
    editor.getAppState(),
  );
}

export async function save() {
  const elements = editor.getSceneElements();
  const appState = editor.getAppState();
  const files = editor.getFiles();
  const svg = await exportToSvg({
    elements,
    files,
    appState: { ...appState, exportEmbedScene: true },
    skipInliningFonts: true,
  });
  return { json: serializeAsJSON(elements, appState, files, "local"), svg: svg.outerHTML };
}
