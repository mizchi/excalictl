import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: { options: { typeAware: true, typeCheck: true } },
  pack: {
    entry: ["src/index.ts", "src/cli.ts", "src/browser.ts", "src/local-ui.ts"],
    dts: true,
    fixedExtension: false,
    platform: "node",
    target: "node24",
  },
  test: { testTimeout: 30000, hookTimeout: 30000 },
});
