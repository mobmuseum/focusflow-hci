import { defineConfig, mergeConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import base from "./vitest.config.ts";

export default mergeConfig(
  base,
  defineConfig({
    resolve: {
      alias: {
        postgres: fileURLToPath(
          new URL("./tests/postgres-client.ts", import.meta.url),
        ),
      },
    },
    test: {
      maxWorkers: 2,
      testTimeout: 20000,
      hookTimeout: 20000,
      env: { DATABASE_URL: "postgresql://test@localhost/focusflow_test" },
    },
  }),
);
