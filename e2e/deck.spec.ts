import { expect, test, type Page } from "@playwright/test";

async function openDeck(page: Page) {
  await page.goto("/");
  const deck = page.locator("[data-deck]");
  await deck.scrollIntoViewIfNeeded();
  await expect(deck.locator("[data-deck-ready]")).toHaveAttribute(
    "data-deck-ready",
    "true",
  );
  return deck;
}

test("the deck is a plain list without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const list = page.getByRole("list", { name: "The deck" });
  await expect(list).toBeVisible();
  await expect(
    list.getByRole("heading", { name: "NYC Taxi ML" }),
  ).toBeVisible();
  await expect(list).toContainText("Runner-up");
  await expect(list).toContainText("MATLAB Onramp");
  await expect(page.locator("[data-deck] [data-card]")).toHaveCount(0);
  await context.close();
});

test("picking a card shows its face; Escape puts it back", async ({ page }) => {
  const deck = await openDeck(page);
  const card = deck.getByRole("button", { name: /NYC Taxi ML/ });
  await card.focus();
  await page.keyboard.press("Enter");
  const face = deck.getByRole("dialog", { name: "NYC Taxi ML" });
  await expect(face).toBeVisible();
  await expect(face).toBeFocused();
  await expect(face).toContainText("view repository");
  await page.keyboard.press("Escape");
  await expect(deck.getByRole("dialog")).toHaveCount(0);
  await expect(card).toBeFocused();
});

test("the back key and a click outside also return the card", async ({
  page,
}) => {
  const deck = await openDeck(page);
  await deck.getByRole("button", { name: "pick a card" }).click();
  const face = deck.getByRole("dialog");
  await expect(face).toBeVisible();
  await face.getByRole("button", { name: "back to the deck" }).click();
  // Gone from the DOM, not just hidden mid-flip.
  await expect(deck.locator('[role="dialog"]')).toHaveCount(0);

  await deck.getByRole("button", { name: "pick a card" }).click();
  await expect(face).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(deck.locator('[role="dialog"]')).toHaveCount(0);
});

test("shuffle reorders the deck and filters change the count", async ({
  page,
}) => {
  const deck = await openDeck(page);
  const cards = deck.locator("[data-card]");
  await expect(cards).toHaveCount(9);
  const before = await cards.evaluateAll((els) =>
    els.map((e) => e.getAttribute("aria-label")),
  );
  await deck.getByRole("button", { name: "shuffle" }).click();
  // The riffle runs ~1.3 s; leave room for a slow CI runner.
  await expect(deck.locator("[aria-live]")).toHaveText("Shuffled 9 cards", {
    timeout: 12000,
  });
  await expect
    .poll(() =>
      cards.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label"))),
    )
    .not.toEqual(before);

  await deck.getByRole("button", { name: "certificates" }).click();
  await expect(cards).toHaveCount(2);
  await deck.getByRole("button", { name: "projects" }).click();
  await expect(cards).toHaveCount(6);
});

test("arrow keys walk the fan and 1 shuffles", async ({ page }) => {
  const deck = await openDeck(page);
  const cards = deck.locator("[data-card]");
  await cards.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(cards.first()).toBeFocused();
  await page.keyboard.press("1");
  // The riffle runs ~1.3 s; leave room for a slow CI runner.
  await expect(deck.locator("[aria-live]")).toHaveText("Shuffled 9 cards", {
    timeout: 12000,
  });
});

test("reduced motion opens the card at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const deck = await openDeck(page);
  await deck
    .getByRole("button", { name: /certificate: MATLAB Onramp/ })
    .focus();
  await page.keyboard.press("Enter");
  await expect(deck.getByRole("dialog", { name: "MATLAB Onramp" })).toBeVisible(
    {
      timeout: 500,
    },
  );
});

test("no horizontal scroll at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDeck(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
