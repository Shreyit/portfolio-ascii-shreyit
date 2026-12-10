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

test("the avatar lives at the bottom of the page, before the footer", async ({
  page,
}) => {
  await page.goto("/");
  const whoami = page.locator("#whoami");
  await expect(
    whoami.getByRole("img", { name: /Portrait of Shreyit Sinha/ }),
  ).toHaveCount(1);
  const order = await page.evaluate(() => {
    const press = document.querySelector("#press")!;
    const who = document.querySelector("#whoami")!;
    return (
      press.compareDocumentPosition(who) & Node.DOCUMENT_POSITION_FOLLOWING
    );
  });
  expect(order).toBeTruthy();
  await expect(page.locator(".hero-card")).toHaveCount(0);

  await whoami.scrollIntoViewIfNeeded();
  await expect(whoami.locator("[data-portrait-ready]")).toHaveAttribute(
    "data-portrait-ready",
    "true",
    { timeout: 15000 },
  );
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
