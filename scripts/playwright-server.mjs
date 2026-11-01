import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import next from "next";

// Browser tests must never use the developer's hosted database from .env.local.
process.env.DATABASE_URL = "";
process.env.VERCEL = "";

// Keep browser-test compilation separate from a developer's running .next.
const build = `.data/playwright-${process.pid}`;
const tsconfig = `${build}.tsconfig.json`;
// Next's custom dev server loads next.config.ts itself; its `conf` option
// does not reach the dev router. Set these before prepare to keep builds isolated.
process.env.FOCUSFLOW_TEST_BUILD_DIR = build;
process.env.FOCUSFLOW_TEST_TSCONFIG = tsconfig;
await mkdir(".data", { recursive: true });
await writeFile(
  tsconfig,
  JSON.stringify({
    extends: "../tsconfig.json",
    compilerOptions: { baseUrl: ".." },
    include: [
      "../next-env.d.ts",
      "../app/**/*.ts",
      "../app/**/*.tsx",
      "../components/**/*.tsx",
      "../lib/**/*.ts",
      "../stores/**/*.ts",
    ],
    exclude: ["../node_modules", "../frontend"],
  }),
);
const app = next({
  dev: true,
  dir: process.cwd(),
  hostname: "127.0.0.1",
  port: 3100,
});
await app.prepare();
createServer(app.getRequestHandler()).listen(3100, "127.0.0.1");
