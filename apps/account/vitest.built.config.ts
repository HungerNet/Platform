import { defineConfig } from "vitest/config";

/** Tests of what the builds made: `pnpm check:pages`, after `pnpm build`. */
export default defineConfig({ test: { include: ["built/**/*.test.ts"], environment: "node", testTimeout: 60_000 } });
