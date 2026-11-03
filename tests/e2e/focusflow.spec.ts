import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const text =
  "Working memory holds information for a short time. It helps us follow a thought.\n\nSwitching tasks can make a passage harder to follow. A little space can help.\n\nStudents can choose the reading settings that feel comfortable. Preferences can change over time.\n\nThis is the final paragraph. You have reached the end of this reading.";
async function guest(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue on this device" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function importText(page: Page, content = text) {
  await page.getByLabel("Document title").fill("Working memory and reading");
  await page.getByLabel("Paste your text").fill(content);
  await page.getByRole("button", { name: "Open in reader" }).click();
  await expect(page).toHaveURL(/\/read\//);
  await expect(
    page.getByRole("heading", { name: "Working memory and reading" }),
  ).toBeVisible();
}
async function accessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

for (const nativeUUID of [true, false]) {
  test(`local registration and password sign-in${nativeUUID ? "" : " without randomUUID"}`, async ({
    page,
  }) => {
    if (!nativeUUID) await disableRandomUUID(page);
    await page.goto("/login");
    await accessible(page);
    const email = `reader-${Date.now()}@example.test`;
    await page.getByLabel("Name", { exact: true }).fill("Alex");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page
      .getByLabel("Password", { exact: false })
      .fill("a calm local passphrase");
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Welcome, Alex." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page
      .getByRole("button", { name: "Already have an account? Sign in" })
      .click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page
      .getByLabel("Password", { exact: false })
      .fill("a calm local passphrase");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
}

test("device sign-in without randomUUID works without pre-consent telemetry", async ({
  page,
}) => {
  await disableRandomUUID(page);
  const recorded: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/telemetry")) recorded.push(request.url());
  });
  await guest(page);
  expect(recorded).toHaveLength(0);
  await expect(
    page.getByRole("heading", { name: "Welcome, Reader." }),
  ).toBeVisible();
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe("undefined");
});

async function disableRandomUUID(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, "randomUUID", {
      value: undefined,
      configurable: true,
    });
  });
}

test("reader controls, keyboard focus, persistence and three accessible themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await guest(page);
  await importText(page);
  await page.getByRole("switch", { name: "Bionic text", exact: true }).click();
  await expect(page.locator("[data-bionic]").first()).toBeVisible();
  await page
    .getByRole("slider", { name: "Bionic intensity", exact: true })
    .focus();
  await page.keyboard.press("ArrowRight");
  await page.getByRole("switch", { name: "Line focus", exact: true }).click();
  const reading = page.getByRole("region", {
    name: "Reading text",
    exact: true,
  });
  await reading.focus();
  await page.keyboard.press("ArrowDown");
  await expect(reading.locator('[data-focus-active="true"]')).toHaveAttribute(
    "data-focus-index",
    "1",
  );
  await page
    .getByRole("combobox", { name: "Focus unit", exact: true })
    .selectOption("sentence");
  await expect(reading.locator('[data-focus-active="true"]')).toHaveCount(1);
  await page.getByRole("slider", { name: "Font size", exact: true }).focus();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/settings") &&
      response.ok() &&
      response.request().postDataJSON()?.fontSize === 20,
  );
  await page.keyboard.press("ArrowRight");
  await saved;
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Bionic text", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("slider", { name: "Font size", exact: true }),
  ).toHaveValue("20");
  for (const [label, theme] of [
    ["Calm cream", "light"],
    ["Restful dark", "dark"],
    ["High contrast", "contrast"],
  ] as const) {
    await page.getByRole("radio", { name: label, exact: true }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await accessible(page);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({
      path: `test-results/reader-${theme}.png`,
      fullPage: true,
    });
  }
  await page.screenshot({
    path: "test-results/reader-contrast.png",
    fullPage: true,
  });
  await page
    .getByRole("combobox", { name: "Typeface", exact: true })
    .selectOption("dyslexic");
  expect(
    await page.evaluate(async () => {
      await document.fonts.load("19px OpenDyslexic");
      return document.fonts.check("19px OpenDyslexic");
    }),
  ).toBe(true);
  const resetSaved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/settings") &&
      response.ok() &&
      response.request().postDataJSON()?.fontSize === 19 &&
      response.request().postDataJSON()?.font === "atkinson" &&
      response.request().postDataJSON()?.theme === "light",
  );
  await page
    .getByRole("button", { name: "Reset reading preferences", exact: true })
    .click();
  await resetSaved;
  await page.reload();
  await expect(
    page.getByRole("slider", { name: "Font size", exact: true }),
  ).toHaveValue("19");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("preferences save only real edits and recover after a failed save", async ({
  page,
}) => {
  let fail = true;
  const writes: unknown[] = [];
  await page.route("**/api/settings", async (route) => {
    writes.push(route.request().postDataJSON());
    if (fail)
      await route.fulfill({
        status: 503,
        json: { error: "Temporarily unavailable." },
      });
    else await route.continue();
  });
  await guest(page);
  await importText(page);
  await page.clock.install();
  await page.clock.runFor(600);
  expect(writes).toHaveLength(0);
  const retry = page.getByRole("button", { name: "Retry save", exact: true });
  await expect(retry).toHaveCount(0);

  const failed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/settings") && response.status() === 503,
  );
  await page.getByRole("switch", { name: "Bionic text", exact: true }).click();
  await page.clock.runFor(600);
  await failed;
  await expect(retry).toBeVisible();
  expect(writes).toHaveLength(1);

  fail = false;
  const saved = page.waitForResponse(
    (response) => response.url().endsWith("/api/settings") && response.ok(),
  );
  await retry.click();
  await page.clock.runFor(600);
  await saved;
  await expect(retry).toHaveCount(0);
  expect(writes).toHaveLength(2);
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Bionic text", exact: true }),
  ).toBeChecked();
  await page.clock.runFor(600);
  expect(writes).toHaveLength(2);
  await expect(retry).toHaveCount(0);
});

test("preferences reconcile an edit undone while its save is in flight", async ({
  page,
}) => {
  await guest(page);
  await importText(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes: number[] = [];
  await page.route("**/api/settings", async (route) => {
    const fontSize = route.request().postDataJSON().fontSize as number;
    writes.push(fontSize);
    if (writes.length === 1) await gate;
    await route.continue();
  });
  const pending = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/settings") &&
      request.postDataJSON()?.fontSize === 20,
  );
  const fontSize = page.getByRole("slider", { name: "Font size", exact: true });
  await fontSize.focus();
  await page.keyboard.press("ArrowRight");
  await pending;
  await page.keyboard.press("ArrowLeft");
  await expect(fontSize).toHaveValue("19");
  const restored = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/settings") &&
      response.ok() &&
      response.request().postDataJSON()?.fontSize === 19,
  );
  release();
  await restored;
  expect(writes).toEqual([20, 19]);
  await page.reload();
  await expect(fontSize).toHaveValue("19");
  await expect(
    page.getByRole("button", { name: "Retry save", exact: true }),
  ).toHaveCount(0);
});

test("baseline blocks scaffolds and API access; telemetry rejects content", async ({
  page,
}) => {
  await guest(page);
  await importText(page);
  const readerUrl = page.url();
  const docId = readerUrl.split("/").at(-1)!;
  await page.getByRole("link", { name: "Preferences", exact: true }).click();
  await page.getByLabel("Participant condition").selectOption("baseline");
  await page.getByRole("button", { name: "Apply condition" }).click();
  await expect(
    page.getByRole("heading", { name: "Plain reading is active" }),
  ).toBeVisible();
  await page.goto(readerUrl);
  await expect(page.getByText("Plain reader", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.locator("[data-bionic]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Simplify/ })).toHaveCount(0);
  const origin = new URL(page.url()).origin;
  const simplify = await page.request.post("/api/simplify", {
    headers: { origin },
    data: {
      docId,
      selection: "Working memory holds information for a short time.",
    },
  });
  expect(simplify.status()).toBe(403);
  const event = {
    id: crypto.randomUUID(),
    type: "document_opened",
    timestamp: new Date().toISOString(),
    payload: { docId, text: "This must never be accepted" },
  };
  const ingest = await page.request.post("/api/telemetry", {
    headers: { origin },
    data: { events: [event] },
  });
  expect(ingest.status()).toBe(400);
  await accessible(page);
});

test("20-page PDF extraction and mobile reading aids", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await guest(page);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles({
    name: "twenty-pages.pdf",
    mimeType: "application/pdf",
    buffer: pdfFixture(20),
  });
  await expect(
    page.getByRole("heading", { name: "twenty-pages", exact: true }),
  ).toBeVisible({ timeout: 60000 });
  await expect(page.getByText("20-page PDF", { exact: true })).toBeVisible();
  const last = page.locator("[data-paragraph-index]").last();
  await expect(last).toContainText("Page 20.");
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeVisible();
  await page.getByRole("button", { name: "Reading aids", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("switch", { name: "Bionic text", exact: true }).click();
  await page.getByRole("switch", { name: "Line focus", exact: true }).click();
  await accessible(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.locator('[data-paragraph-index="0"]').evaluate((element) => {
    window.scrollTo({
      top: element.getBoundingClientRect().top + window.scrollY - 190,
      behavior: "instant",
    });
  });
  await expect(page.locator('[data-focus-active="true"]')).toHaveAttribute(
    "data-paragraph-index",
    "0",
  );
  await last.scrollIntoViewIfNeeded();
  await expect
    .poll(async () =>
      Number(
        await page
          .locator('[data-focus-active="true"]')
          .getAttribute("data-paragraph-index"),
      ),
    )
    .toBeGreaterThan(15);
  await last.click();
  await expect(page.locator('[data-focus-active="true"]')).toHaveAttribute(
    "data-paragraph-index",
    "19",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/reader-mobile.png",
    fullPage: false,
  });
});

test("text and Markdown files import without interpreting HTML", async ({
  page,
}) => {
  await guest(page);
  for (const extension of ["txt", "md"]) {
    await expect(page.locator('input[type="file"]')).toBeEnabled();
    await page.locator('input[type="file"]').setInputFiles({
      name: `notes.${extension}`,
      mimeType: "text/plain",
      buffer: Buffer.from(
        "A literal <script>alert(1)</script>.\n\nAnother paragraph.",
      ),
    });
    await expect(
      page.getByRole("region", { name: "Reading text" }),
    ).toContainText("<script>alert(1)</script>");
    await page
      .getByRole("link", { name: "My documents", exact: true })
      .first()
      .click();
  }
});

test("inline simplification, selection popup, original and unavailable state", async ({
  page,
}) => {
  // Keep this deterministic even when a developer has configured a real key.
  await page.route("**/api/simplify", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: "AI simplification is unavailable right now.",
      }),
    }),
  );
  await guest(page);
  await importText(page);
  await page.getByRole("switch", { name: "Line focus", exact: true }).click();
  await page
    .getByRole("button", { name: "Simplify paragraph 1", exact: true })
    .click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "AI simplification is unavailable" }),
  ).toBeVisible();
  await page.route("**/api/simplify", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/plain",
      headers: { "X-Simplify-Cache": "miss" },
      body: "Working memory briefly holds what you are thinking about.",
    }),
  );
  await page.locator('[data-paragraph-index="1"]').evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page
    .getByRole("button", { name: "Simplify selected text", exact: true })
    .click();
  const card = page.getByRole("complementary", { name: "In simpler words" });
  await expect(card).toContainText("Working memory briefly holds");
  await expect(card.getByText("AI-generated", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Show original" }).click();
  await expect(card.locator("blockquote")).toContainText(
    "Switching tasks can make",
  );
  await accessible(page);
});

for (const mobile of [false, true]) {
  test.describe(`paragraph simplification on ${mobile ? "touch" : "desktop"}`, () => {
    test.use({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1000 },
      hasTouch: mobile,
    });
    test("keeps the action beside a long paragraph and simplifies that passage", async ({
      page,
    }) => {
      const paragraphs = [
        "An earlier passage. " +
          "Working memory holds information briefly. ".repeat(80).trim(),
        "A later passage. " +
          "Switching tasks can make reading harder. ".repeat(30).trim(),
      ];
      const selections: string[] = [];
      await page.route("**/api/simplify", (route) => {
        selections.push(route.request().postDataJSON().selection);
        return route.fulfill({
          status: 200,
          contentType: "text/plain",
          body: "A simpler explanation of this paragraph.",
        });
      });
      await guest(page);
      await importText(page, paragraphs.join("\n\n"));
      const paragraphActions = page.getByRole("button", {
        name: /^Simplify paragraph \d+$/,
      });
      await expect(paragraphActions).toHaveCount(0);
      const tools = async () => {
        if (mobile)
          await page
            .getByRole("button", { name: "Reading aids", exact: true })
            .click();
      };
      await tools();
      await page
        .getByRole("switch", { name: "Line focus", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Focus unit", exact: true })
        .selectOption("paragraph");
      if (mobile) await page.keyboard.press("Escape");

      const later = page.locator('[data-paragraph-index="1"]');
      await later.click();
      await expect(later).toHaveAttribute("data-focus-active", "true");
      await expect(paragraphActions).toHaveCount(1);
      await expect(paragraphActions).toHaveAccessibleName(
        "Simplify paragraph 2",
      );
      const earlier = page.locator('[data-paragraph-index="0"]');
      const earlierWidth = (await earlier.boundingBox())!.width;
      await earlier.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        window.scrollTo({
          top: window.scrollY + rect.top + rect.height / 2,
          behavior: "instant",
        });
      });
      await earlier.click();
      await expect(earlier).toHaveAttribute("data-focus-active", "true");
      await expect(paragraphActions).toHaveCount(1);
      expect((await earlier.boundingBox())!.width).toBe(earlierWidth);
      const button = page.getByRole("button", {
        name: "Simplify paragraph 1",
        exact: true,
      });
      await expect(button).toBeInViewport();
      expect((await earlier.boundingBox())!.y).toBeLessThan(0);
      expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      if (mobile) await button.tap();
      else {
        await button.focus();
        await page.keyboard.press("Enter");
      }
      await expect.poll(() => selections).toEqual([paragraphs[0]]);
      const card = page.getByRole("complementary", {
        name: "In simpler words",
      });
      await expect(card).toContainText("A simpler explanation");
      await card.getByRole("button", { name: "Show original" }).click();
      await expect(card.locator("blockquote")).toHaveText(paragraphs[0]!);

      await tools();
      await page
        .getByRole("combobox", { name: "Focus unit", exact: true })
        .selectOption("sentence");
      if (mobile) await page.keyboard.press("Escape");
      await later.locator("[data-focus-index]").first().click();
      await expect(paragraphActions).toHaveCount(1);
      await expect(paragraphActions).toHaveAccessibleName(
        "Simplify paragraph 2",
      );
      await paragraphActions.click();
      await expect.poll(() => selections).toEqual(paragraphs);
      await expect(card).toContainText("A simpler explanation");
      await tools();
      await page
        .getByRole("switch", { name: "Line focus", exact: true })
        .click();
      if (mobile) await page.keyboard.press("Escape");
      await expect(paragraphActions).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await accessible(page);
      await page.screenshot({
        path: `test-results/paragraph-action-${mobile ? "mobile" : "desktop"}.png`,
      });
    });
  });
}

test("reader focus mode preserves reading and provides button and keyboard exits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await guest(page);
  await importText(page);
  await page
    .getByRole("button", { name: "Enter focus mode", exact: true })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Reading aids", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Reading text", exact: true }),
  ).toContainText("Working memory holds");
  await expect(
    page.getByRole("button", { name: "Leave focus mode", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Enter focus mode", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Reading aids", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Enter focus mode", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Leave focus mode", exact: true })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  await accessible(page);
});

function pdfFixture(pages: number): Buffer {
  const fontId = pages * 2 + 3;
  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, index) => `${3 + index * 2} 0 R`).join(" ")}] >>`,
  );
  for (let i = 0; i < pages; i++) {
    const content = `BT /F1 12 Tf 50 750 Td (Page ${i + 1}. Working memory holds information briefly.) Tj 0 -20 Td (Read at your own pace. This is a real PDF text layer.) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
    );
    objects.push(
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    );
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}
