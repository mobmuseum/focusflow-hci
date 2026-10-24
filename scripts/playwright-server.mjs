import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import next from "next";
import config from "../next.config.ts";

// Keep browser-test compilation separate from a developer's running .next.
const build = `.data/playwright-${process.pid}`;
const tsconfig = `${build}.tsconfig.json`;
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
  conf: { ...config, distDir: build, typescript: { tsconfigPath: tsconfig } },
});
await app.prepare();
createServer(app.getRequestHandler()).listen(3100, "127.0.0.1");
