import { check, checkScene, isPoint, maxBytes, validId } from "./scene.ts";
import type { LibraryAsset, LibraryEntry } from "./types.ts";

interface Entry extends LibraryEntry {
  elements: unknown[];
}

export function readLibrary(source: string): Entry[] {
  check(Buffer.byteLength(source) <= maxBytes, "ライブラリは 2 MiB までです");
  const data = JSON.parse(source.replace(/^\uFEFF/, ""));
  check(
    data?.type === "excalidrawlib" && data.version === 2 && Array.isArray(data.libraryItems),
    ".excalidrawlib v2 の libraryItems が必要です",
  );
  const ids = new Set<string>();
  return data.libraryItems.map((item: unknown): Entry => {
    check(
      item && typeof item === "object" && "id" in item && validId(item.id),
      "ライブラリの ID が不正です",
    );
    const { id } = item;
    check(!ids.has(id), id + ": ライブラリの ID が重複しています");
    ids.add(id);
    const name = "name" in item ? item.name : undefined;
    check(name == null || typeof name === "string", id + ": 素材名が不正です");
    check("elements" in item && Array.isArray(item.elements), id + ": elements が必要です");
    return { id, ref: `lib:${id}`, ...(name && { name }), elements: item.elements };
  });
}

export function searchLibrary(source: string, query = ""): LibraryEntry[] {
  const term = query.toLowerCase().replace(/^lib:/, "");
  return readLibrary(source)
    .filter(({ id, name }) => id.toLowerCase().includes(term) || name?.toLowerCase().includes(term))
    .map(({ id, ref, name }) => ({ id, ref, ...(name && { name }) }));
}

// ライブラリの他の素材に未対応の図形があっても、選択したものだけを SDK に渡す。
export function libraryAsset(entries: Entry[] | undefined, ref: string): LibraryAsset {
  check(entries, ref + ": --library FILE.excalidrawlib を指定してください");
  let entry = entries.find((e) => e.ref === ref);
  if (!entry) {
    const matches = entries.filter((e) => e.name === ref.slice(4));
    check(matches.length, ref + ": 素材が見つかりません");
    check(matches.length === 1, ref + ": 同名の素材があります。ID を指定してください");
    entry = matches[0];
  }
  const warnings: string[] = [];
  const elements = entry.elements.map((value) => {
    check(value && typeof value === "object" && !Array.isArray(value), ref + ": 要素が不正です");
    const e: Record<string, unknown> = { ...value };
    if (e.type === "text" && e.rawText === e.originalText) delete e.rawText;
    if (e.type !== "line" && e.type !== "arrow" && e.type !== "freedraw") return e;
    if (isPoint(e.lastCommittedPoint)) {
      if (!warnings.length)
        warnings.push(ref + " の作図途中の点 lastCommittedPoint は保存されません");
      e.lastCommittedPoint = null;
    }
    // 旧形式の線は最初の点が (0, 0) 以外のことがある。絶対座標を保つ。
    check(
      Array.isArray(e.points) &&
        e.points.length > 0 &&
        e.points.every(isPoint) &&
        typeof e.x === "number" &&
        typeof e.y === "number",
      ref + ": points または原点が不正です",
    );
    const [dx, dy] = e.points[0];
    e.x += dx;
    e.y += dy;
    e.points = e.points.map(([x, y]) => [x - dx, y - dy]);
    return e;
  });
  const scene = { type: "excalidraw", version: 2, elements };
  checkScene(scene);
  return { elements: scene.elements, warnings };
}
