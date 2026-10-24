import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";

// Use a production server with an isolated, disposable database. No real uploads.
const baseURL = process.env.PERFORMANCE_BASE_URL ?? "http://127.0.0.1:3300";
const origin = new URL(baseURL).origin;
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname))
  throw new Error("Run performance fixtures against a local test server.");
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || "msedge",
});
const reports = [];
try {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  const headers = { origin };
  const auth = await context.request.post("/api/auth", {
    headers,
    data: { action: "guest" },
  });
  if (!auth.ok()) throw new Error(`Test sign-in failed (${auth.status()}).`);
  const page = await context.newPage();
  await page.goto("/dashboard");
  const paragraph =
    "University students compare ideas, explain their reasoning and review evidence. " +
    "A quiet study space and clear instructions can help a reader work at their own pace. ";
  for (const [label, paragraphs, repetitions] of [
    ["20-page", 100, 4],
    ["large", 1000, 5],
    ["long-paragraph", 1, 5500],
  ]) {
    const text = Array.from({ length: paragraphs }, (_, index) =>
      `Passage ${index + 1}. ${paragraph.repeat(repetitions)}`.trim(),
    ).join("\n\n");
    const imported = await context.request.post("/api/documents", {
      headers,
      data: { title: `Synthetic ${label}`, format: "paste", text },
    });
    if (!imported.ok())
      throw new Error(`Import failed (${imported.status()}).`);
    const { id } = await imported.json();
    for (const bionic of [false, true]) {
      await page.goto("about:blank");
      const settings = await context.request.patch("/api/settings", {
        headers,
        data: { bionic, lineFocus: true, granularity: "paragraph" },
      });
      if (!settings.ok()) throw new Error("Test settings could not be saved.");
      const samples = [];
      for (let run = 0; run < 3; run++) {
        await page.goto("about:blank");
        await page.goto(`/read/${id}`, { waitUntil: "domcontentloaded" });
        await page
          .getByRole("region", { name: "Reading text", exact: true })
          .waitFor();
        await page.waitForFunction(() => {
          const reader = document.querySelector("[data-reader-ready]");
          return reader
            ? reader.getAttribute("data-reader-ready") === "true"
            : document.querySelector('[role="switch"]:not([disabled])');
        });
        if (
          (await page
            .getByRole("switch", { name: "Bionic text", exact: true })
            .isChecked()) !== bionic ||
          !(await page
            .getByRole("switch", { name: "Line focus", exact: true })
            .isChecked())
        )
          throw new Error("Fixture preferences changed before measurement.");
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        samples.push(
          await page.evaluate(() => ({
            readerReadyMs: Math.round(performance.now()),
            firstContentfulPaintMs: Math.round(
              performance.getEntriesByName("first-contentful-paint")[0]
                ?.startTime ?? 0,
            ),
            domElements: document.getElementsByTagName("*").length,
            bionicElements: document.querySelectorAll("[data-bionic]").length,
          })),
        );
      }
      reports.push({
        fixture: label,
        characters: text.length,
        paragraphs,
        bionic,
        samples,
      });
      console.log(JSON.stringify(reports.at(-1)));
    }
  }
  const report = {
    measuredAt: new Date().toISOString(),
    browser: browser.version(),
    node: process.version,
    conditions:
      "Production build, loopback, 1440x1000, no CPU/network throttling, three hard navigations per fixture; browser cache warmed after first navigation. Ready includes hydration and two animation frames.",
    reports,
  };
  if (process.env.PERFORMANCE_REPORT)
    await writeFile(
      process.env.PERFORMANCE_REPORT,
      JSON.stringify(report, null, 2) + "\n",
    );
  if (
    process.env.PERFORMANCE_ASSERT === "true" &&
    reports.some((report) =>
      report.samples.some((sample) => sample.readerReadyMs >= 2000),
    )
  )
    throw new Error(
      "Reader ready exceeded the 2,000 ms local performance budget.",
    );
} finally {
  await browser.close();
}
