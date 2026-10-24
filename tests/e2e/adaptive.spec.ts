import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { defaultSettings } from "../../lib/settings";

const headers = { origin: "http://127.0.0.1:3100" };
const content =
  "First paragraph discusses memory. A second sentence develops that idea.\n\nSecond paragraph discusses attention. Its final sentence describes effort.\n\nThird paragraph is future material. It should not enter a sentence recap early.";
async function reader(page: Page, preferences = {}) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/login");
  await page.getByLabel("Name", { exact: true }).fill("Adaptive reader");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`adaptive-${crypto.randomUUID()}@example.test`);
  await page
    .getByLabel("Password", { exact: false })
    .fill("a calm study passphrase");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const settings = {
    mode: "manual",
    density: "full",
    checkins: false,
    checkinMinutes: 20,
    breaks: false,
    breakMinutes: 25,
    recovery: true,
    ...preferences,
  };
  expect(
    (
      await page.request.patch("/api/adaptive", { headers, data: settings })
    ).ok(),
  ).toBe(true);
  const result = await page.request.post("/api/documents", {
    headers,
    data: { title: "Adaptive reading", text: content, format: "paste" },
  });
  expect(result.ok()).toBe(true);
  const { id } = await result.json();
  await page.goto(`/read/${id}`);
  await expect(
    page.getByRole("button", { name: "Check in now", exact: true }),
  ).toBeEnabled();
  return id as string;
}
async function accessible(page: Page) {
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
}
test("adaptive: a check-in changes automatic density, and a manual override persists", async ({
  page,
}) => {
  await reader(page, { mode: "automatic" });
  await page.getByRole("button", { name: "Check in now", exact: true }).click();
  await page
    .getByRole("button", { name: "5 · very high", exact: true })
    .click();
  await expect(
    page.getByText("How much effort are you using?", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "4", exact: true }).click();
  await expect(page.locator("[data-density]")).toHaveAttribute(
    "data-density",
    "minimal",
  );
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("group", { name: "Layout density" })
      .getByRole("button", { name: "Minimal", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Expand reading aids", { exact: true }),
  ).toBeVisible();
  await page.getByText("Why this layout?", { exact: true }).click();
  await expect(
    page.getByText("Automatic changes are on.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "A rating of 5, or two ratings of at least 4, suggests trying Minimal.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByText("Why this layout?", { exact: true }).click();
  await page
    .getByRole("button", { name: "Return to Full", exact: true })
    .click();
  await expect(page.locator("[data-density]")).toHaveAttribute(
    "data-density",
    "full",
  );
  await page.reload();
  await expect(page.locator("[data-density]")).toHaveAttribute(
    "data-density",
    "full",
  );
  await page.getByText("Why this layout?", { exact: true }).click();
  await expect(page.getByText(/Automatic changes are off/)).toBeVisible();
  await page.getByText("Why this layout?", { exact: true }).click();
  await accessible(page);
});
test("adaptive: break recovery retains the exact sentence and generates optional takeaways", async ({
  page,
}) => {
  await reader(page);
  await page.getByRole("switch", { name: "Line focus", exact: true }).click();
  await page
    .getByRole("combobox", { name: /Focus unit/ })
    .selectOption("sentence");
  const reading = page.getByRole("region", {
    name: "Reading text",
    exact: true,
  });
  await reading.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-focus-index="1"]')).toHaveAttribute(
    "data-focus-active",
    "true",
  );
  let requested: unknown;
  await page.route("**/api/summarize", async (route) => {
    requested = route.request().postDataJSON();
    await route.fulfill({
      json: {
        summary: {
          takeaways: [
            "Memory is discussed in the opening paragraph.",
            "The second sentence develops that idea.",
          ],
        },
        cached: false,
      },
    });
  });
  await page.getByRole("button", { name: "Take a break", exact: true }).click();
  await page
    .getByRole("button", { name: "Start 2-minute break", exact: true })
    .click();
  await expect(
    page.getByText("A little breathing room", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Return to workspace", exact: true })
    .click();
  const card = page.getByRole("region", {
    name: "Welcome back. Here is where you left off.",
    exact: true,
  });
  await expect(card).toContainText("Paragraph 1 of 3 · Sentence 2");
  await expect(card.locator("blockquote")).toHaveText(
    "A second sentence develops that idea.",
  );
  expect(requested).toBeUndefined();
  await card
    .getByRole("button", { name: "Generate AI takeaways", exact: true })
    .click();
  await expect(card.getByRole("listitem")).toHaveCount(2);
  expect(requested).toMatchObject({
    paragraphIndex: 0,
    sentenceIndex: 1,
    granularity: "sentence",
  });
  await accessible(page);
  await card
    .getByRole("button", { name: "Resume reading", exact: true })
    .click();
  await expect(card).toHaveCount(0);
  await expect(reading).toBeFocused();
  await expect(page.locator('[data-focus-index="1"]')).toHaveAttribute(
    "data-focus-active",
    "true",
  );
});
test("adaptive: break snooze and task timer pause leave steps untouched", async ({
  page,
}) => {
  await reader(page);
  const result = await page.request.post("/api/tasks", {
    headers,
    data: {
      title: "Reading work",
      source: "manual",
      steps: [{ text: "Read the article", estMinutes: 5 }],
    },
  });
  expect(result.ok()).toBe(true);
  const { task } = await result.json();
  await page.goto(`/tasks/${task.id}`);
  await page
    .getByRole("button", { name: "Start next step (5 min)", exact: true })
    .click();
  await expect(page.getByText("Working", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Take a break", exact: true }).click();
  await page
    .getByRole("button", { name: "Snooze 5 minutes", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Ready for a short break?",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Take a break", exact: true }).click();
  await page
    .getByRole("button", { name: "Start 2-minute break", exact: true })
    .click();
  await expect(page.getByText("Paused", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Resume timer", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Return to workspace", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Resume timer", exact: true }),
  ).toBeEnabled();
  await expect(page.getByText("Paused", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Complete step 1", exact: true }),
  ).not.toBeChecked();
});
test("adaptive: time away excludes prompts and offers a recovery card after one minute", async ({
  page,
}) => {
  await reader(page, {
    checkins: true,
    checkinMinutes: 5,
    breaks: true,
    breakMinutes: 5,
  });
  await page.clock.install();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.clock.runFor(6 * 60000);
  await expect(
    page.getByRole("heading", { name: "A quick check-in", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "Ready for a short break?",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("heading", {
      name: "Welcome back. Here is where you left off.",
      exact: true,
    }),
  ).toBeVisible();
});
test("adaptive: baseline has no check-ins, density, break or recovery aids", async ({
  page,
}) => {
  const id = await reader(page);
  expect(
    (
      await page.request.patch("/api/participant", {
        headers,
        data: { condition: "baseline" },
      })
    ).ok(),
  ).toBe(true);
  await page.goto(`/read/${id}`);
  await expect(
    page.getByRole("heading", { name: "Adaptive reading", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-density]")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Check in now", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Take a break", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("focusflow:offer-break")),
  );
  await expect(
    page.getByRole("button", { name: "Start 2-minute break", exact: true }),
  ).toHaveCount(0);
  for (const path of ["checkins", "breaks", "summarize"])
    expect(
      (await page.request.post(`/api/${path}`, { headers, data: {} })).status(),
    ).toBe(403);
  await accessible(page);
});

test("adaptive: scheduled prompts use active time and break snooze waits five more active minutes", async ({
  page,
}) => {
  await reader(page, {
    checkins: true,
    checkinMinutes: 5,
    breaks: true,
    breakMinutes: 5,
  });
  await page.clock.install();
  const minute = async () => {
    await page.evaluate(() =>
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" })),
    );
    await page.clock.runFor(60000);
  };
  for (let index = 0; index < 5; index++) await minute();
  await expect(
    page.getByRole("heading", { name: "A quick check-in", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Skip check-in", exact: true })
    .click();
  await page.clock.runFor(1000);
  await expect(
    page.getByRole("heading", {
      name: "Ready for a short break?",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Snooze 5 minutes", exact: true })
    .click();
  for (let index = 0; index < 4; index++) await minute();
  await expect(
    page.getByRole("heading", {
      name: "Ready for a short break?",
      exact: true,
    }),
  ).toHaveCount(0);
  await minute();
  await expect(
    page.getByRole("button", { name: "Skip check-in", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Skip check-in", exact: true })
    .click();
  await page.clock.runFor(3000);
  await expect(
    page.getByRole("heading", {
      name: "Ready for a short break?",
      exact: true,
    }),
  ).toBeVisible();
});

test("adaptive: mobile minimal layout, check-ins and recovery meet contrast in all themes", async ({
  page,
}) => {
  await reader(page, { density: "minimal" });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark", "contrast"] as const) {
    expect(
      (
        await page.request.patch("/api/settings", {
          headers,
          data: { ...defaultSettings, theme },
        })
      ).ok(),
    ).toBe(true);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page
      .getByRole("button", { name: "Check in now", exact: true })
      .click();
    await accessible(page);
    await page
      .getByRole("button", { name: "Skip check-in", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Take a break", exact: true })
      .click();
    await accessible(page);
    await page
      .getByRole("button", { name: "Start 2-minute break", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Return to workspace", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Welcome back. Here is where you left off.",
        exact: true,
      }),
    ).toBeVisible();
    await accessible(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `.data/phase3-mobile-${theme}.png`,
      fullPage: true,
    });
  }
});

test("adaptive: returning to Full works when preferences cannot save", async ({
  page,
}) => {
  await reader(page, { density: "minimal", mode: "automatic" });
  // Enter a manual Minimal layout before simulating a disconnected API.
  await page
    .getByRole("group", { name: "Layout density" })
    .getByRole("button", { name: "Minimal", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Return to Full", exact: true }),
  ).toBeVisible();
  await page.route("**/api/adaptive", (route) => route.abort("failed"));
  await page
    .getByRole("button", { name: "Return to Full", exact: true })
    .click();
  await expect(page.locator("[data-density]")).toHaveAttribute(
    "data-density",
    "full",
  );
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "Layout density" })
      .getByRole("button", { name: "Full", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByText(
      /Your layout changed for this session but could not be saved/,
    ),
  ).toBeVisible();
});
