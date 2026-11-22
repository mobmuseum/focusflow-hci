import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const headers = { origin: "http://127.0.0.1:3100" };

test("researchers preview and bulk-create CSV and Excel accounts with accessible validation", async ({
  page,
  browser,
}) => {
  const email = `import-researcher-${randomUUID()}@example.test`;
  expect(
    (
      await page.request.post("/api/auth", {
        headers,
        data: {
          action: "register",
          displayName: "Import researcher",
          email,
          password: "a research import passphrase",
        },
      })
    ).status(),
  ).toBe(200);
  if (!process.env.PLAYWRIGHT_TEST_DB)
    throw new Error("An isolated test database is required.");
  execFileSync(process.execPath, ["scripts/researcher.mjs", "grant", email], {
    env: {
      ...process.env,
      DATABASE_URL: "",
      VERCEL: "",
      FOCUSFLOW_DB_PATH: process.env.PLAYWRIGHT_TEST_DB,
    },
    stdio: "pipe",
  });
  await page.goto("/study/researcher");
  const panel = page.getByRole("region", {
    name: "Bulk import users",
    exact: true,
  });
  await expect(panel).toBeVisible();
  const download = page.waitForEvent("download");
  await panel.getByRole("link", { name: "Download CSV template" }).click();
  expect((await download).suggestedFilename()).toBe("users-import.csv");

  const file = panel.getByLabel("User import file");
  await file.setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,email,password\nAvery,avery@example.test,short"),
  });
  await panel.getByRole("button", { name: "Preview users" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "Row 2: Password must be text between 10 and 128 characters.",
  );
  await expect(
    panel.getByRole("button", { name: /Create \d+ users/ }),
  ).toHaveCount(0);

  const importedEmail = `imported-${randomUUID()}@example.test`;
  const secondEmail = `imported-${randomUUID()}@example.test`;
  const password = 'a private, "CSV" passphrase';
  const csv = {
    name: "users.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `name,email,password\r\n"Avery, Study",${importedEmail},"a private, ""CSV"" passphrase"\r\nRiley Study,${secondEmail},a second private passphrase`,
    ),
  };
  await file.setInputFiles(csv);
  await panel.getByRole("button", { name: "Preview users" }).click();
  await expect(
    panel.getByRole("heading", { name: "Review user accounts" }),
  ).toBeFocused();
  await expect(
    panel.getByRole("cell", { name: "Avery, Study", exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByRole("cell", { name: importedEmail, exact: true }),
  ).toBeVisible();
  await expect(panel).not.toContainText(password);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await panel.getByRole("button", { name: "Cancel import" }).click();
  await expect(file).toBeFocused();
  await expect(panel.getByRole("table")).toHaveCount(0);
  await panel.getByRole("button", { name: "Preview users" }).click();
  await expect(
    panel.getByRole("button", { name: "Create 2 users" }),
  ).toBeEnabled();
  await panel.getByRole("button", { name: "Create 2 users" }).focus();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("status")).toContainText(
    "2 user accounts created.",
  );
  await expect(file).toBeFocused();
  await expect(panel.getByRole("table")).toHaveCount(0);

  await file.setInputFiles(csv);
  await panel.getByRole("button", { name: "Preview users" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "An account with this email already exists.",
  );
  await expect(
    panel.getByRole("button", { name: "Create 2 users" }),
  ).toHaveCount(0);
  await expect(panel.getByRole("alert")).toBeFocused();

  await file.setInputFiles("tests/fixtures/users-import.xlsx");
  await panel.getByRole("button", { name: "Preview users" }).click();
  await expect(
    panel.getByRole("cell", { name: "avery.import@example.test", exact: true }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Create 2 users" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "2 user accounts created.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  for (const credentials of [
    { email: importedEmail, password, displayName: "Avery, Study" },
    {
      email: "avery.import@example.test",
      password: "  avery private passphrase  ",
      displayName: "Avery Study",
    },
  ]) {
    const context = await browser.newContext();
    try {
      expect(
        (
          await context.request.post("http://127.0.0.1:3100/api/auth", {
            headers,
            data: {
              action: "login",
              email: credentials.email,
              password: credentials.password,
            },
          })
        ).status(),
      ).toBe(200);
      const status = await (
        await context.request.get("http://127.0.0.1:3100/api/study")
      ).json();
      expect(status.researcher).toBe(false);
      expect(status.enrollment).toBeNull();
      expect(
        (
          await context.request.post(
            "http://127.0.0.1:3100/api/study/researcher/users/import",
            {
              headers,
              data: { action: "create", researcher: true, users: [] },
            },
          )
        ).status(),
      ).toBe(403);
      const participant = await context.newPage();
      await participant.goto("http://127.0.0.1:3100/dashboard");
      await expect(
        participant.getByRole("heading", {
          name: `Welcome, ${credentials.displayName}.`,
          exact: true,
        }),
      ).toBeVisible();
      await participant.goto("http://127.0.0.1:3100/study");
      await expect(
        participant.getByRole("heading", {
          name: "Bulk import users",
          exact: true,
        }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});
