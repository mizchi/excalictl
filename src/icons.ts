import { createRequire } from "node:module";
import type { IconifyJSON } from "@iconify-json/lucide";
import type { IconAsset, IconPlacement, LibraryAsset } from "./types.ts";
import { libraryAsset, readLibrary } from "./library.ts";
import { check, validId } from "./scene.ts";
import { checkIcon } from "./drawing.ts";

// 変換に必要なセットだけを Node.js で開く。入力からパッケージ名やパスを組み立てない。
const local = createRequire(import.meta.url);
function catalog(set: string): IconifyJSON {
  return set === "lucide"
    ? local("@iconify-json/lucide/icons.json")
    : local("@iconify-json/logos/icons.json");
}
export function searchIcons(query: string) {
  const term = query.toLowerCase();
  return (
    ["lucide", "logos"]
      .flatMap((set) => Object.keys(catalog(set).icons).map((key) => set + ":" + key))
      // logos 1.2.17 の million-icon は Chromium では全ピクセルが透明になる。
      .filter((name) => name !== "logos:million-icon" && name.includes(term))
      .sort((a, b) => a.length - b.length || a.localeCompare(b, "en"))
  );
}

export function iconAssets(refs: IconPlacement[], library?: string): (IconAsset | LibraryAsset)[] {
  check(refs.length <= 32, "アイコンは 32 個までです");
  const entries = library === undefined ? undefined : readLibrary(library);
  let count = 0;
  const ids = new Set<string>();
  return refs.map(({ name, id, size, stroke }) => {
    check(validId(id) && !ids.has(id), id + ": アイコン ID が不正または重複しています");
    ids.add(id);
    checkIcon(name, size, stroke);
    if (name.startsWith("lib:")) {
      const asset = libraryAsset(entries, name);
      count += asset.elements.length;
      check(count <= 500, "ライブラリの要素数は合計 500 までです");
      return asset;
    }
    const [set, key] = name.split(":");
    const pack = catalog(set);
    const alias = pack.aliases?.[key];
    check(
      !alias || Object.keys(alias).every((k) => k === "parent"),
      name + ": 変形付きの別名は未対応です",
    );
    const canonical = alias?.parent ?? key;
    check(Object.hasOwn(pack.icons, canonical), name + ": アイコンが見つかりません");
    const asset = pack.icons[canonical];
    return {
      left: asset.left ?? pack.left ?? 0,
      top: asset.top ?? pack.top ?? 0,
      width: asset.width ?? pack.width ?? 16,
      height: asset.height ?? pack.height ?? 16,
      body: asset.body,
    };
  });
}
