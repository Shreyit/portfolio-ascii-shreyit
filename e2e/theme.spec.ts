import { expect, test } from "@playwright/test";

const theme = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.dataset.theme);

test.describe("theme", () => {
  test("toggling flips the theme and persists across reload", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect(await theme(page)).toBe("dark");

    const toggle = page.getByRole("button", { name: /^theme:/ });
    await expect(toggle).toHaveText("theme: dark");
    await toggle.click();

    // The dissolve switches the theme at its midpoint, then clears itself.
    await expect.poll(() => theme(page)).toBe("light");
    await expect(toggle).toHaveText("theme: light");
    await expect(page.locator(".theme-dissolve")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe(
      "light",
    );
    const bg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(bg).toBe("rgb(244, 241, 234)");

    await page.reload();
    expect(await theme(page)).toBe("light");
    await expect(toggle).toHaveText("theme: light");

    await toggle.click();
    await expect.poll(() => theme(page)).toBe("dark");
    await page.reload();
    expect(await theme(page)).toBe("dark");
  });

  test("follows a light system preference when nothing is saved", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    expect(await theme(page)).toBe("light");
    await expect(
      page.locator('meta[name="theme-color"]').first(),
    ).toHaveAttribute("content", "#f4f1ea");
  });

  test("reduced motion switches instantly", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/");
    await page.getByRole("button", { name: /^theme:/ }).click();
    expect(await theme(page)).toBe("light");
    await expect(page.locator(".theme-dissolve")).toHaveCount(0);
  });

  test("light mode has no horizontal scroll", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
