import { defineConfig } from "vite-plus";

// ブラウザを起動せず、実際に変異したモジュールを直接呼ぶテストを実行する。
export default defineConfig({
  test: { include: ["test/*.test.ts"], exclude: ["test/*.integration.test.ts"] },
});
