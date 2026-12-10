import { expect, test, type Page } from "@playwright/test";

async function openStage(page: Page) {
  await page.goto("/");
  const section = page.getByRole("region", { name: "Press conference" });
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator("[data-press-ready]")).toHaveAttribute(
    "data-press-ready",
    "true",
  );
  return section;
}

test("the press conference is readable without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const section = page.getByRole("region", { name: "Press conference" });
  await expect(section).toBeVisible();
  await expect(section).toContainText(
    "SHREYIT SINHA · analytics × sustainability",
  );
  await expect(section).toContainText("Are you open to work?");
  await expect(section).toContainText("open to internships and collaborations");
  await context.close();
});

test("clicking a front-row journalist takes the question", async ({ page }) => {
  const section = await openStage(page);
  const journalist = section
    .getByRole("button", {
      name: /^Journalist from .* asks: What's your stack\?/,
    })
    .first();
  await journalist.click();
  await expect(section.locator("[data-press-answer]")).toContainText(
    "Python, SQL and R for analysis",
  );
  await expect(section).toContainText("ON:the stack");
});

test("asking your own question shows the live answer", async ({ page }) => {
  await page.route("**/api/talk", async (route) => {
    const body = route.request().postDataJSON() as { question: string };
    expect(body.question).toBe("Do you like maps?");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ answer: "Mocked: maps are great." }),
    });
  });
  const section = await openStage(page);
  await section.getByLabel("Ask your own question").fill("Do you like maps?");
  await section.getByRole("button", { name: "ask", exact: true }).click();
  await expect(section.locator("[data-press-answer]")).toHaveText(
    "Mocked: maps are great.",
  );
});

test("no horizontal scroll at 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openStage(page);
  const scrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(scrollWidth).toBeLessThanOrEqual(360);
});
