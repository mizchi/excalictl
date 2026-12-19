#!/usr/bin/env node
import { run } from "./cli.ts";
if (import.meta.main) await run();
export * from "./cli.ts";
