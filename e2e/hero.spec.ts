import { expect, test, type Page } from "@playwright/test";

const hero = (page: Page) => page.locator("[data-hero-ready]");

test("the train window still is server-rendered without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const still = hero(page).locator(".train-still").filter({ visible: true });
  await expect(still).toHaveCount(1);
  await expect(still).toHaveAttribute("aria-label", /Shreyit Sinha/);
  const drawn = await still
    .locator("svg path")
    .evaluateAll((paths) =>
      paths.reduce((n, p) => n + (p.getAttribute("d")?.length ?? 0), 0),
    );
  expect(drawn).toBeGreaterThan(2000);
  // The tagline is real text in the DOM, ready for the cursor scramble.
  await expect(
    page.locator(".train-caption .tagline[data-scramble]"),
  ).toBeVisible();
  await context.close();
});

test("the live window loads after the page is idle, moves, and drives the HUD", async ({
  page,
}) => {
  await page.goto("/");
  await expect(hero(page)).toHaveAttribute("data-hero-ready", "true", {
    timeout: 10000,
  });
  const canvas = hero(page).locator("canvas");
  await expect(canvas).toHaveAttribute("data-ready", "true", {
    timeout: 10000,
  });

  const snapshot = () =>
    canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await page.waitForTimeout(700);
  const leaning = await snapshot();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(900);
  expect(await snapshot()).not.toBe(leaning);

  // Speed stays in its band; poles count up as the train runs.
  await expect
    .poll(async () => Number(await page.textContent("[data-train-poles]")), {
      timeout: 8000,
    })
    .toBeGreaterThan(0);
  const speed = Number(await page.textContent("[data-train-speed]"));
  expect(speed).toBeGreaterThanOrEqual(93);
  expect(speed).toBeLessThanOrEqual(99);
});

test("the hero has no floating cards and no separate avatar section", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".hero-card")).toHaveCount(0);
  await expect(page.locator("#whoami")).toHaveCount(0);
});

test("the terminal runs in one floating window on the laptop's screen, not in a card of its own", async ({
  page,
}) => {
  await page.goto("/");
  const terminal = page.getByRole("region", { name: "Interactive terminal" });
  await expect(terminal).toHaveCount(1);
  await expect(page.locator(".train-table .laptop")).toHaveCount(1);
  const win = page.locator(".laptop .laptop-screen .hypr-win");
  await expect(win).toHaveCount(1);
  await expect(win).toContainText("visitor@shreyit");
  await expect(page.locator(".train-table .terminal")).toHaveCount(1);
  await expect(win.locator(".terminal")).toHaveCount(1);
  // The drawing around the screen is decoration, hidden from assistive tech.
  for (const part of [
    ".hypr-bar",
    ".laptop-base",
    ".laptop-cam",
    ".laptop-badge",
    ".laptop-underglow",
  ]) {
    await expect(page.locator(part)).toHaveAttribute("aria-hidden", "true");
  }
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("keeps the still window and never loads the animation", async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForTimeout(2500);
    await expect(hero(page)).toHaveAttribute("data-hero-ready", "false");
    await expect(
      hero(page).locator(".train-still").filter({ visible: true }),
    ).toBeVisible();
  });
});
