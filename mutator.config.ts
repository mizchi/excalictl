import { defineConfig } from "@mizchi/mutator";

export default defineConfig({
  include: ["src/{layout,graph,scene,merge,diagram,path,shapes}.ts"],
  vitestConfig: "vitest.mutation.ts",
  reporters: ["text", "json", "html"],
  concurrency: 3,
});
