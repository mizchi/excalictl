import { judgeSceneIntegrity, type SceneElement } from "@mizchi/vlmkit-judge/scene.ts";
import type { Element, VisualReport } from "./types.ts";

// vlmkit は親子のテキストを二重に数えないため、完全な包含を除外する。
// SDK の text 要素は独立した行なので、この場合も重なりとして報告する。
function containedText(runs: SceneElement[]): VisualReport["findings"] {
  const findings: VisualReport["findings"] = [];
  const contains = (a: SceneElement, b: SceneElement) =>
    b.left >= a.left &&
    b.top >= a.top &&
    b.left + b.width <= a.left + a.width &&
    b.top + b.height <= a.top + a.height;
  for (const [i, a] of runs.entries()) {
    if (!a.text?.trim()) continue;
    for (let j = i + 1; j < runs.length; j++) {
      const b = runs[j];
      if (b.text?.trim() && (contains(a, b) || contains(b, a))) {
        findings.push({
          kind: "text-collision",
          severity: "fail",
          selector: a.path + " x " + b.path,
          message: "一方のテキストがもう一方の描画範囲に完全に重なっています",
        });
        if (findings.length >= 12) return findings;
      }
    }
  }
  return findings;
}

function measureLabels(
  nodes: SVGTextElement[],
  frame: DOMRect,
  elements: Element[],
  [minX, minY]: number[],
  padding: number,
) {
  const parents = new Map<string, SceneElement>();
  const labels = elements
    .filter((e) => e.type === "text")
    .flatMap((e) => e.text!.split("\n").map((line) => ({ line, e })));
  const runs = nodes.map((node, i) => {
    const rect = node.getBoundingClientRect();
    const left = rect.left - frame.left,
      top = rect.top - frame.top;
    const { width, height } = rect;
    const text = node.textContent ?? "";
    // SDK は箱の直後にラベルを描く。配列の順に依存せず、同文なら中心が近い ID を使う。
    const distance = (e: Element) =>
      Math.hypot(
        e.x + e.width / 2 - minX + padding - left - width / 2,
        e.y + e.height / 2 - minY + padding - top - height / 2,
      );
    const match = labels
      .filter(({ line }) => line === text)
      .sort((a, b) => distance(a.e) - distance(b.e))[0];
    if (match) labels.splice(labels.indexOf(match), 1);
    const label = match?.e;
    const style = getComputedStyle(node);
    const id = label?.id ?? `text[${i}]`;
    const box = label?.containerId && elements.find((e) => e.id === label.containerId);
    // 回転した箱には軸に平行な外接矩形で包含判定をしない。
    const parent = box && box.type === "rectangle" && !box.angle && !label?.angle ? box : undefined;
    if (parent) {
      parents.set(parent.id, {
        path: parent.id,
        tag: "svg:rect",
        left: parent.x - minX + padding,
        top: parent.y - minY + padding,
        width: parent.width,
        height: parent.height,
      });
    }
    return {
      path: parent ? parent.id + ">" + id : id,
      tag: "svg:text",
      left,
      top,
      width,
      height,
      text,
      color: style.fill,
      fontSize: parseFloat(style.fontSize),
      opacity: (label?.opacity ?? 100) / 100,
      textMeasured: { width, height },
      clip: {
        left: Math.max(0, left),
        top: Math.max(0, top),
        width: Math.max(0, Math.min(frame.width, left + width) - Math.max(0, left)),
        height: Math.max(0, Math.min(frame.height, top + height) - Math.max(0, top)),
      },
    };
  });
  return { parents, runs };
}

// 文字を除いた背景を描画する。大きな図でも背景のバッファは最大 2048px 四方。
async function paintBackground(root: SVGSVGElement, frame: DOMRect) {
  root.querySelector("metadata")?.remove();
  const scale = Math.min(1, 2048 / Math.max(frame.width, frame.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(frame.width * scale));
  canvas.height = Math.max(1, Math.ceil(frame.height * scale));
  root.setAttribute("width", String(canvas.width));
  root.setAttribute("height", String(canvas.height));
  root.setAttribute("preserveAspectRatio", "none");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(root.outerHTML);
  await image.decode();
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  return ctx;
}

// SDK が生成した SVG だけを Chromium に載せる。入力の SVG は挿入しない。
export async function inspectVisual(
  root: SVGSVGElement,
  elements: Element[],
  bounds: number[],
  padding: number,
): Promise<VisualReport> {
  const nodes = [...root.querySelectorAll("text")];
  document.body.append(root);
  try {
    await document.fonts.ready;
    const frame = root.getBoundingClientRect();
    const { parents, runs } = measureLabels(nodes, frame, elements, bounds, padding);
    for (const node of nodes) node.remove();
    const ctx = await paintBackground(root, frame);
    const { canvas } = ctx;
    const samples: SceneElement[] = runs.map((run) => {
      if (!run.clip.width || !run.clip.height) return run;
      const x = Math.floor(((run.clip.left + run.clip.width / 2) * canvas.width) / frame.width);
      const y = Math.floor(((run.clip.top + run.clip.height / 2) * canvas.height) / frame.height);
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      return { ...run, background: `rgb(${r}, ${g}, ${b})` };
    });
    const { findings } = judgeSceneIntegrity([...parents.values(), ...samples], {
      viewport: frame.width,
      image: samples.length
        ? undefined
        : {
            width: canvas.width,
            height: canvas.height,
            data: new Uint8Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer),
          },
    });
    return {
      textRuns: runs.length,
      findings: [
        ...containedText(samples),
        ...findings.map(({ kind, severity, selector, message }) => ({
          kind,
          severity,
          selector,
          message,
        })),
      ],
    };
  } finally {
    root.remove();
  }
}
