import { test, expect } from "@playwright/test";

test("sign-in recovers from a stalled auth request and permits a retry", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (milliseconds) =>
      timeout(milliseconds === 30000 ? 50 : milliseconds);
  });
  await page.route("**/api/auth", async (route) => {
    await new Promise<void>((done) => setTimeout(done, 200));
    await route
      .fulfill({
        status: 503,
        json: { error: "Workspace temporarily unavailable." },
      })
      .catch(() => {});
  });
  await page.goto("/login");
  const alert = page
    .getByRole("region", { name: "Make yourself at home" })
    .getByRole("alert");
  const guest = page.getByRole("button", { name: "Continue on this device" });
  await guest.click();
  await expect(alert).toContainText("Sign-in took too long");
  await expect(guest).toBeEnabled();
  await page.unroute("**/api/auth");
  await page.route("**/api/auth", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Workspace temporarily unavailable." },
    }),
  );
  await guest.click();
  await expect(alert).toContainText("Workspace temporarily unavailable");
  await expect(guest).toBeEnabled();
});
