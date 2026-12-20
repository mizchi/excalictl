import { defineConfig } from "@mizchi/mutator";

export default defineConfig({
  include: ["src/{layout,graph,scene,merge,diagram,path,shapes,bindings,command}.ts"],
  vitestConfig: "vitest.mutation.ts",
  reporters: ["text", "json", "html"],
  concurrency: 3,
});
