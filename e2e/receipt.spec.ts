import { expect, test } from "@playwright/test";

const PDF = "/Shreyit_Sinha_Resume.pdf";
const SECTION = { name: "The one-page printout." } as const;

test("the printout and receipt are readable without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const section = page.getByRole("region", SECTION);
  await section.scrollIntoViewIfNeeded();
  const receipt = section.getByRole("article", { name: "Résumé at a glance" });
  await expect(receipt).toBeVisible();
  for (const text of [
    "ROLE",
    "AI Engineer Intern",
    "AI DataCraftTech",
    "CGPA",
    "8.1",
    "TISS Mumbai",
    "BLITZ · Sankhya",
    "ready to ship ✓",
    "THANK YOU FOR READING",
  ]) {
    await expect(receipt).toContainText(text);
  }
  // The miniature page is already printed (no feed without JS).
  const sheet = section.getByRole("link", {
    name: /Preview the one-page résumé/,
  });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("EXPERIENCE");
  // The printer is pixel art, idle (READY showing, PRINTING hidden).
  const art = section.locator("svg[data-printer-art]");
  await expect(art).toBeVisible();
  await expect(art.locator('[data-part="ready"]')).toBeVisible();
  await expect(art.locator('[data-part="busy"]')).toBeHidden();
  await context.close();
});

test("preview and download point at the PDF", async ({ page }) => {
  await page.goto("/");
  const section = page.getByRole("region", SECTION);
  const preview = section.getByRole("link", { name: "Preview", exact: true });
  await expect(preview).toHaveAttribute("href", PDF);
  await expect(preview).toHaveAttribute("target", "_blank");
  const download = section.getByRole("link", { name: "Download PDF" });
  await expect(download).toHaveAttribute("href", PDF);
  await expect(download).toHaveAttribute("download", /\.pdf$/);
  await expect(section).toContainText(/PDF · 1 page · .*updated \w{3} \d{4}/);
});

test("the page feeds out once the section is in view", async ({ page }) => {
  await page.goto("/");
  const section = page.getByRole("region", SECTION);
  await section.scrollIntoViewIfNeeded();
  const stage = section.locator("[data-receipt-stage]");
  // Mid-print the LCD reads PRINTING and the carriage sweeps the rail.
  await expect(stage).toHaveAttribute("data-print", "page");
  const art = stage.locator("svg[data-printer-art]");
  await expect(art.locator('[data-part="busy"]')).toBeVisible();
  await expect(art.locator('[data-part="ready"]')).toBeHidden();
  await expect
    .poll(() =>
      art
        .locator('[data-part="carriage"]')
        .evaluate((el) => getComputedStyle(el).transform),
    )
    .not.toBe("none");
  await expect(stage).toHaveAttribute("data-print", "done", {
    timeout: 10_000,
  });
  await expect(
    section.getByRole("button", { name: "Print receipt" }),
  ).toBeVisible();
});

test("no horizontal scroll at 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await page.getByRole("region", SECTION).scrollIntoViewIfNeeded();
  const scrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(scrollWidth).toBeLessThanOrEqual(360);
});
