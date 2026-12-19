export type Attributes = Record<string, string | number | null>;
import { parseXml, requireValue as check } from "./drawing.ts";

export const escapeXml = (text: string | number) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

// 変換時と違い、入力自体が出力に残る。受け付けるのは静的な SVG とローカル参照だけ。
const tags = new Set(
  (
    "svg g title desc defs symbol use marker rect circle ellipse polygon polyline path line text tspan " +
    "linearGradient radialGradient stop pattern clipPath mask style filter feDropShadow"
  ).split(" "),
);
function localCss(value: string) {
  const rest = value
    .replace(/url\(\s*#[\w.-]+\s*\)/gi, "")
    .replace(/url\("data:application\/font-woff;base64,d09GRg[A-Za-z0-9+/=]+"\)/g, "")
    .replace(/@(?:font-face|keyframes)\b/g, "");
  check(
    !/url\s*\(|@|\\|\/\*|(?:image|image-set|src)\s*\(/i.test(rest),
    "外部参照または未対応の CSS です",
  );
}

export function staticRoot(source: string, nested = false) {
  const root = parseXml(source.replace(/^\uFEFF/, ""));
  const ids = new Set<string>();
  for (const el of [root, ...root.querySelectorAll("*")]) {
    const icon = el.localName === "image" && !nested;
    check(tags.has(el.localName) || icon, "未対応の要素 " + el.localName);
    if (el.hasAttribute("id")) {
      check(el.id && !ids.has(el.id), "ID が空または重複しています " + el.id);
      ids.add(el.id);
    }
    if (el.localName === "style") localCss(el.textContent);
    for (const a of el.attributes) {
      check(
        !/^on/i.test(a.localName) && !["base", "src"].includes(a.localName),
        "未対応の属性 " + a.name,
      );
      if (a.localName === "href") {
        if (icon) {
          check(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/.test(a.value), "未対応の画像です");
          const bytes = Uint8Array.from(atob(a.value.split(",")[1]), (c) => c.charCodeAt(0));
          staticRoot(new TextDecoder("utf-8", { fatal: true }).decode(bytes), true);
        } else check(/^#[\w.-]+$/.test(a.value), "外部参照は未対応です");
      }
      if (a.name === "style" || /url\s*\(|\\|\/\*/i.test(a.value)) localCss(a.value);
    }
  }
  return root;
}

// 文書構造の判定は DOMParser に任せる。走査は検証済みノードと原文中の位置を対応付けるためだけに行う。
export function sourceEditor(source: string, root: Element) {
  const elements = [root, ...root.querySelectorAll("*")];
  interface Span {
    tag: string;
    raw: string;
    start: number;
    end: number;
    openEnd: number;
    close?: number;
  }
  const spans = new Map<Element, Span>(),
    stack: Span[] = [],
    edits: { start: number; end: number; value: string }[] = [];
  const token =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w.-]+)(?:[^"'>]|"[^"]*"|'[^']*')*>/g;
  for (const match of source.matchAll(token)) {
    const [raw, closing, tag] = match;
    if (!tag) continue;
    if (closing) {
      const span = stack.pop();
      check(span?.tag === tag, "終了タグの対応が不正です");
      span.close = match.index;
      span.end = match.index + raw.length;
    } else {
      const el = elements[spans.size];
      check(el?.localName === tag, "開始タグの対応が不正です");
      const span = {
        tag,
        raw,
        start: match.index,
        end: match.index + raw.length,
        openEnd: match.index + raw.length,
      };
      spans.set(el, span);
      if (!raw.endsWith("/>")) stack.push(span);
    }
  }
  check(spans.size === elements.length && !stack.length, "XML の位置を特定できません");
  const edit = (start: number, end: number, value: string) => edits.push({ start, end, value });
  const attrs = (el: Element, changes: Attributes, copy = false) => {
    const { start, raw } = spans.get(el)!;
    const pending = new Map(Object.entries(changes));
    const updated = raw.replace(
      /(\s+)([^\s=]+)(\s*=\s*)(["'])(.*?)\4/gs,
      (original, space, key, eq, q) => {
        if (!pending.has(key)) return original;
        const value = pending.get(key)!;
        pending.delete(key);
        if (value === null) return "";
        if (el.getAttribute(key) === String(value)) return original;
        // 入力の引用符、実体参照、属性順を変更対象以外で保持する。
        return space + key + eq + q + escapeXml(value) + q;
      },
    );
    let extra = "";
    for (const [key, value] of pending)
      if (value !== null) extra += " " + key + '="' + escapeXml(value) + '"';
    const out = updated.replace(/\/?>$/, (end) => extra + end);
    if (!copy && raw !== out) edit(start, start + raw.length, out);
    return out;
  };
  const content = (el: Element, text: string) => {
    const span = spans.get(el)!;
    check(
      el.localName === "text" && span.close && [...el.childNodes].every((n) => n.nodeType === 3),
      "単純な text 要素のみ変更できます",
    );
    if (text !== el.textContent) edit(span.openEnd, span.close, escapeXml(text));
  };
  const append = (el: Element, xml: string) => {
    const at = spans.get(el)!.close;
    check(at !== undefined, "空タグには追加できません");
    edit(at, at, xml);
  };
  const after = (el: Element, xml: string) => {
    const at = spans.get(el)!.end;
    edit(at, at, xml);
  };
  const finish = () => {
    const pieces = [];
    let cursor = 0;
    for (const { start, end, value } of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
      check(start >= cursor, "同じ箇所への編集が競合しています");
      pieces.push(source.slice(cursor, start), value);
      cursor = end;
    }
    pieces.push(source.slice(cursor));
    const output = pieces.join("");
    if (edits.length) staticRoot(output);
    return output;
  };
  return { attrs, content, append, after, finish };
}
