import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue on this device" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
}
async function manualPlan(page: Page) {
  await page
    .getByRole("button", { name: /Create a plan manually|New checklist/ })
    .click();
  await page
    .getByRole("textbox", { name: "Task title", exact: true })
    .fill("Psychology assignment");
  await page
    .getByRole("textbox", { name: "Step description" })
    .fill("Read the assignment requirements");
  await page.getByRole("button", { name: "Save step", exact: true }).click();
  await page.getByRole("button", { name: "Add a step", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Step description" })
    .fill("Draft the first outline");
  await page.getByRole("spinbutton", { name: "Estimated minutes" }).fill("15");
  await page.getByRole("button", { name: "Save step", exact: true }).click();
  await page.getByRole("button", { name: "Save plan", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks\/[a-f0-9-]+$/);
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
test("tasks: manual editing, keyboard reordering and completion persist", async ({
  page,
}) => {
  await signIn(page);
  await manualPlan(page);
  await page
    .getByRole("button", { name: "Move step 2 up", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("list", { name: "Task steps" });
  await expect(list.getByRole("listitem").first()).toContainText(
    "Draft the first outline",
  );
  await page
    .getByRole("checkbox", { name: "Complete step 1", exact: true })
    .click();
  await expect(page.getByText(/1 of 2 steps complete/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: "Complete step 1", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Edit step 2", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Step description" })
    .fill("Review the rubric <script>safe text</script>");
  await page.getByRole("button", { name: "Save step", exact: true }).click();
  await expect(list).toContainText("<script>safe text</script>");
  await expect(list.locator("script")).toHaveCount(0);
  await accessible(page);
  await page.screenshot({
    path: "test-results/task-workspace.png",
    fullPage: true,
  });
});
test("tasks: brief import and generated plans are reviewed before saving", async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByLabel("Choose an assignment brief")).toBeEnabled();
  await page.getByLabel("Choose an assignment brief").setInputFiles({
    name: "brief.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "Write an essay comparing attention theories. Include a discussion of evidence.",
    ),
  });
  await expect(
    page.getByRole("textbox", { name: "Paste assignment requirements" }),
  ).toHaveValue(/attention theories/);
  const plan = {
    title: "Attention theory essay",
    steps: Array.from({ length: 5 }, (_, index) => ({
      text: `Review requirement ${index + 1}`,
      estMinutes: 10,
    })),
  };
  await page.route("**/api/decompose", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ plan, cached: false }),
    }),
  );
  await page
    .getByRole("button", { name: "Break into steps", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review your plan" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByText("AI-generated", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit step 1", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Step description" })
    .fill("Read the rubric first");
  await page.getByRole("button", { name: "Save step", exact: true }).click();
  await page.getByRole("button", { name: "Save plan", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Attention theory essay", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "Task steps" })).toContainText(
    "Read the rubric first",
  );
  await accessible(page);
});
test("tasks: baseline keeps checklists and blocks AI planning", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Preferences", exact: true }).click();
  await page.getByLabel("Participant condition").selectOption("baseline");
  await page.getByRole("button", { name: "Apply condition" }).click();
  await expect(
    page.getByRole("heading", { name: "Plain reading is active" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Break into steps", exact: true }),
  ).toHaveCount(0);
  await manualPlan(page);
  await page
    .getByRole("checkbox", { name: "Complete step 1", exact: true })
    .click();
  await expect(page.getByText(/1 of 2 steps complete/)).toBeVisible();
  expect(
    (
      await page.request.post("/api/decompose", {
        headers: { origin: new URL(page.url()).origin },
        data: { brief: "A valid assignment brief to be decomposed." },
      })
    ).status(),
  ).toBe(403);
  await accessible(page);
});
