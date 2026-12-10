import { expect, test, type Page } from "@playwright/test";

async function openGallery(page: Page) {
  await page.goto("/");
  const section = page.getByRole("region", { name: "Scenes" });
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator("[data-scenes-ready]")).toHaveAttribute(
    "data-scenes-ready",
    "true",
  );
  return section;
}

test("the gallery shows a static scene without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const section = page.getByRole("region", { name: "Scenes" });
  const text = await section.locator(".ascii-pre").textContent();
  expect(text?.trim().length ?? 0).toBeGreaterThan(200);
  await context.close();
});

test("tabs switch scenes and the canvas comes alive", async ({ page }) => {
  const section = await openGallery(page);
  const tabs = section.getByRole("tab");
  expect(await tabs.count()).toBeGreaterThanOrEqual(5);
  await expect(section.locator(".ascii-canvas")).toHaveAttribute(
    "data-ready",
    "true",
  );

  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(section.locator(".ascii-canvas")).toHaveAttribute(
    "data-ready",
    "true",
  );

  // Arrow keys move between tabs.
  await tabs.nth(1).press("ArrowRight");
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
});

test("sliders tune the running scene", async ({ page }) => {
  const section = await openGallery(page);
  const slider = section.getByRole("slider").first();
  const output = section.locator(".scenes-param output").first();
  const before = await output.textContent();
  await slider.focus();
  await slider.press("End");
  await expect(output).not.toHaveText(before ?? "");
  await section.getByRole("button", { name: "reset sim" }).click();
  await expect(output).toHaveText(before ?? "");
});
