import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { defaultSettings } from "../../lib/settings";

async function guest(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue on this device" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function reading(page: Page, text: string, bionic = true) {
  const headers = { origin: new URL(page.url()).origin };
  const imported = await page.request.post("/api/documents", {
    headers,
    data: { title: "Accessible reading fixture", format: "paste", text },
  });
  expect(imported.status()).toBe(201);
  const { id } = await imported.json();
  // Unmount the dashboard before changing fixtures through the API, so its
  // debounced preference save cannot overwrite the new reader settings.
  await page.goto("about:blank");
  expect(
    (
      await page.request.patch("/api/settings", {
        headers,
        data: { ...defaultSettings, bionic, lineFocus: true },
      })
    ).ok(),
  ).toBe(true);
  await page.goto(`/read/${id}`);
  await expect(page.locator('[data-reader-ready="true"]')).toBeVisible();
  return id as string;
}

test("hardening: large readings retain searchable, selectable text and exact focus across distant paragraphs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await guest(page);
  const text = Array.from({ length: 1000 }, (_, index) =>
    `Passage ${index + 1}. ${"Students explain their reasoning and review evidence. A clear paragraph preserves context. ".repeat(8)}`.trim(),
  ).join("\n\n");
  await reading(page, text);
  const paragraphs = page.locator("[data-paragraph-index]");
  await expect(paragraphs).toHaveCount(1000);
  expect(
    await paragraphs.evaluateAll((elements) =>
      elements.map((element) => element.textContent).join("\n\n"),
    ),
  ).toBe(text);
  expect(await page.locator("[data-bionic]").count()).toBeLessThan(4000);
  const last = paragraphs.last();
  await expect(last.locator("[data-bionic]")).toHaveCount(0);
  expect(
    await last.evaluate(
      (element) => getComputedStyle(element.parentElement!).contentVisibility,
    ),
  ).toBe("auto");
  expect(await last.ariaSnapshot()).toContain("Passage 1000");
  expect(
    await page.evaluate(() =>
      (window as unknown as { find: (text: string) => boolean }).find(
        "Passage 1000.",
      ),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    "Passage 1000.",
  );
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator("[data-bionic]").first()).toBeVisible();
  await last.click();
  await expect(last).toHaveAttribute("data-focus-active", "true");
  await expect(
    page.getByRole("button", { name: /^Simplify paragraph \d+$/ }),
  ).toHaveAccessibleName("Simplify paragraph 1000");
  const area = page.getByRole("region", { name: "Reading text", exact: true });
  await area.evaluate((element) => element.focus({ preventScroll: true }));
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('[data-focus-active="true"]')).toHaveAttribute(
    "data-paragraph-index",
    "998",
  );
  await page
    .getByRole("combobox", { name: "Focus unit", exact: true })
    .selectOption("sentence");
  const focused = page.locator('[data-focus-active="true"]');
  await expect(focused).toHaveCount(1);
  await expect(focused.locator("xpath=..")).toHaveAttribute(
    "data-paragraph-index",
    "998",
  );
  await area.evaluate((element) => element.focus({ preventScroll: true }));
  await page.keyboard.press("ArrowRight");
  await expect(focused).toContainText("Students explain");
});

test("hardening: skip link, mobile dialog focus, narrow reflow and forced colors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/login");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await guest(page);
  await reading(
    page,
    "A first paragraph about accessible reading.\n\nA second paragraph preserves the source.",
    false,
  );
  const trigger = page.getByRole("button", {
    name: "Reading aids",
    exact: true,
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  for (let index = 0; index < 22; index++) {
    await page.keyboard.press("Tab");
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  const explanation = page.getByText("Why this layout?", { exact: true });
  await explanation.click();
  const popup = page
    .getByText("You control the layout. Automatic changes are off.", {
      exact: true,
    })
    .locator("..");
  const popupBox = (await popup.boundingBox())!;
  expect(popupBox.x).toBeGreaterThanOrEqual(0);
  expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(320);
  await explanation.click();
  for (const theme of ["light", "dark", "contrast"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
  }
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await trigger.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  expect(
    await trigger.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).toBe("solid");
  expect(
    await trigger.evaluate(
      (element) => getComputedStyle(element).transitionDuration,
    ),
  ).toBe("1e-05s");
  const first = page.locator('[data-paragraph-index="0"]');
  await first.click();
  const action = page.getByRole("button", {
    name: "Simplify paragraph 1",
    exact: true,
  });
  await expect(action).toBeInViewport();
  const header = (await page.getByRole("banner").boundingBox())!;
  expect((await action.boundingBox())!.y).toBeGreaterThanOrEqual(
    header.y + header.height,
  );
  await page.getByRole("button", { name: "Take a break", exact: true }).click();
  const prompt = page.getByRole("complementary", {
    name: "Ready for a short break?",
    exact: true,
  });
  await expect(prompt).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        parseFloat(
          document.documentElement.style.getPropertyValue("--break-height"),
        ),
      ),
    )
    .toBeGreaterThan(0);
  await action.evaluate((element) => {
    element.focus();
    element.scrollIntoView({ block: "start", behavior: "instant" });
  });
  const promptBox = (await prompt.boundingBox())!;
  await expect(action).toBeInViewport();
  expect((await action.boundingBox())!.y).toBeGreaterThanOrEqual(
    promptBox.y + promptBox.height,
  );
  await page.getByRole("button", { name: "Keep going", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue("--break-height"),
      ),
    )
    .toBe("");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/study", (route) =>
    route.abort("internetdisconnected"),
  );
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/api/study"),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await failed;
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  expect(errors).toEqual([]);
  await expect(
    page.getByRole("region", { name: "Reading text", exact: true }),
  ).toContainText("A first paragraph about accessible reading.");
});

test("hardening: a very long paragraph enhances nearby chunks without truncating text", async ({
  page,
}) => {
  await guest(page);
  const text =
    "Long source paragraph. " +
    "Keep the original words, punctuation and whitespace intact. "
      .repeat(14000)
      .trim();
  await reading(page, text);
  const paragraph = page.locator('[data-paragraph-index="0"]');
  expect(await paragraph.textContent()).toBe(text);
  expect(await page.locator("[data-bionic]").count()).toBeLessThan(5000);
  await paragraph.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    text,
  );
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await page
    .getByText("End of document", { exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    paragraph.locator(":scope > span").last().locator("[data-bionic]").first(),
  ).toBeVisible();
  expect(await paragraph.textContent()).toBe(text);
});

test("hardening: reading and keyboard focus remain usable without IntersectionObserver", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "IntersectionObserver");
  });
  await guest(page);
  const text = "Preserve every word and punctuation mark. ".repeat(300).trim();
  await reading(page, `${text}\n\nA final paragraph.`);
  const paragraph = page.locator('[data-paragraph-index="0"]');
  expect(await paragraph.textContent()).toBe(text);
  await expect(
    paragraph.locator(":scope > span").last().locator("[data-bionic]").first(),
  ).toBeAttached();
  await page.getByRole("region", { name: "Reading text", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-focus-active="true"]')).toHaveAttribute(
    "data-paragraph-index",
    "1",
  );
});
