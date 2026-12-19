import type { Element } from "./types.ts";
import { check } from "./scene.ts";

// ラベル付きの箱と、有向辺だけの図を原稿へ戻す。記法ごとの制御文字や未接続の要素は拒否する。
export function graphSource(elements: Element[], format: "mmd" | "d2") {
  const mmd = format === "mmd";
  const output = [mmd ? "flowchart TD" : "direction: down"];
  const arrows = elements.filter((e) => e.type === "arrow");
  const captions = new Set(arrows.map((e) => e.id + ".caption"));
  const boxes = new Set<string>();
  const labels = new Map<string, string>();
  for (const e of elements) {
    if (e.type === "text") {
      check(
        e.containerId && !labels.has(e.containerId),
        e.id + ": 独立した文字やラベルの重複は出力できません",
      );
      check(
        e.originalText && /^[\p{L}\p{N}\p{M} .!?()+,。、（）ー・＿-]+$/u.test(e.originalText),
        e.id + ": ラベルに未対応の記号があります",
      );
      labels.set(e.containerId, e.originalText);
    } else if (e.type === "rectangle") {
      if (!captions.has(e.id)) boxes.add(e.id);
    } else check(e.type === "arrow", e.id + ": 未対応の要素 " + e.type);
  }
  check(boxes.size, "原稿にできる箱がありません");
  for (const id of boxes) {
    check(
      /^[A-Za-z][A-Za-z0-9_]*$/.test(id) &&
        !/^(end|graph|direction|style|class|click|subgraph|shape|vars|link|icon|label|width|height|tooltip)$/i.test(
          id,
        ),
      id + ": 未対応の ID",
    );
    const text = labels.get(id);
    check(text, id + ": ラベルがありません");
    output.push(mmd ? "  " + id + '["' + text + '"]' : id + ': "' + text + '"');
    labels.delete(id);
  }
  for (const e of arrows) {
    const a = e.startBinding?.elementId,
      b = e.endBinding?.elementId;
    check(
      a && b && boxes.has(a) && boxes.has(b) && !e.startArrowhead && e.endArrowhead,
      e.id + ": 有向辺の接続が必要です",
    );
    const caption = labels.get(e.id + ".caption");
    labels.delete(e.id + ".caption");
    output.push(
      mmd
        ? "  " + a + " -->" + (caption ? "|" + caption + "|" : "") + " " + b
        : a + " -> " + b + (caption ? ': "' + caption + '"' : ""),
    );
  }
  check(!labels.size, "出力できないラベルがあります");
  return output.join("\n") + "\n";
}
