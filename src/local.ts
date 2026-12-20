import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { build } from "esbuild";
import { openEditor } from "./index.ts";
import { check, maxBytes } from "./scene.ts";
import { page } from "./local-page.ts";
import type { Result } from "./types.ts";

export interface LocalDocument {
  name: string;
  json?: string;
  warnings: string[];
  visual?: boolean;
  strict?: boolean;
}

export type LocalExport = Pick<Result, "svg" | "json" | "warnings"> | { error: string };

// 元ファイルへの書き込みは行わない。保存時も CLI と同じ検証と再読込を行う。
async function exportScene(req: IncomingMessage, options: LocalDocument): Promise<LocalExport> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    check(bytes <= maxBytes, "編集後のシーンは 2 MiB までです");
    chunks.push(chunk);
  }
  const json = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  check(json.trimStart().startsWith("{"), "シーンの JSON が必要です");
  const editor = await openEditor();
  try {
    const result = await editor.convert(json, { nativeOnly: true, visual: options.visual });
    if (options.strict && result.warnings.length)
      return { error: "--strict で保存を中止しました。" + result.warnings.join("\n") };
    return { svg: result.svg, json: result.json, warnings: result.warnings };
  } finally {
    await editor.close();
  }
}

export async function serveLocal(doc: LocalDocument) {
  const assets = new URL(".", import.meta.resolve("@excalidraw/excalidraw"));
  const { outputFiles } = await build({
    stdin: { contents: 'import "./local-ui";', resolveDir: import.meta.dirname },
    bundle: true,
    write: false,
    minify: true,
    format: "iife",
    banner: { js: 'window.EXCALIDRAW_ASSET_PATH = new URL(".", location.href).href;' },
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
  });
  // SDK 0.18 は EXCALIDRAW_ASSET_PATH 指定時も CDN をフォント候補に追加する。
  const script = outputFiles[0].text.replace(
    /`https:\/\/esm\.sh\/[^;]*?\/dist\/prod\/`/,
    "window.EXCALIDRAW_ASSET_PATH",
  );
  const css = await readFile(new URL("index.css", assets));
  const prefix = "/" + randomUUID() + "/";
  let origin: string;
  let busy = false;
  const server = createServer(async (req, res) => {
    const send = (type: string, body: string | Uint8Array, status = 200) => {
      res.writeHead(status, { "Content-Type": type });
      res.end(body);
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; font-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    const missing = () => send("text/plain", "Not found", 404);
    if ("http://" + req.headers.host !== origin || !req.url?.startsWith(prefix)) return missing();
    const path = req.url.slice(prefix.length);
    if (
      req.method === "POST" &&
      path === "export" &&
      req.headers.origin === origin &&
      req.headers["content-type"] === "application/json"
    ) {
      if (busy) return send("application/json", JSON.stringify({ error: "保存中です" }), 409);
      busy = true;
      try {
        const result = await exportScene(req, doc);
        return send("application/json", JSON.stringify(result), "error" in result ? 422 : 200);
      } catch (err) {
        return send(
          "application/json",
          JSON.stringify({
            error: err instanceof Error ? err.message.split("\n")[0] : "保存できません",
          }),
          422,
        );
      } finally {
        busy = false;
      }
    }
    if (req.method !== "GET") return missing();
    if (!path) return send("text/html; charset=utf-8", page);
    if (path === "app.js") return send("text/javascript; charset=utf-8", script);
    if (path === "index.css") return send("text/css", css);
    if (path === "document") return send("application/json", JSON.stringify(doc));
    if (/^fonts\/[\w-]+\/[\w-]+\.woff2$/.test(path)) {
      const data = await readFile(new URL(path, assets)).catch(() => null);
      if (data) return send("font/woff2", data);
    }
    missing();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  check(address && typeof address === "object", "ローカルサーバーを起動できません");
  origin = "http://127.0.0.1:" + address.port;
  return {
    url: origin + prefix,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
