// ABOUTME: End-to-end test of the explorer's layout in Chrome: on a phone the atlas takes the screen.
// ABOUTME: The cartouche opens and closes behind a toggle there, and stays in place on a desktop.
import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page) {
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('#splash')).toBeHidden();
}

// The share of the viewport where the topmost element is the atlas, sampled every 10 pixels.
function atlasShare(page: Page) {
  return page.evaluate(() => {
    const atlas = document.querySelector('#atlas')!;
    let hit = 0;
    let total = 0;
    for (let y = 5; y < window.innerHeight; y += 10) {
      for (let x = 5; x < window.innerWidth; x += 10) {
        total += 1;
        const el = document.elementFromPoint(x, y);
        if (el && atlas.contains(el)) hit += 1;
      }
    }
    return hit / total;
  });
}

test.describe('on a 390x844 phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the atlas covers the screen and the toggle opens and closes the cartouche', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await enter(page);

    const cartouche = page.locator('#cartouche');
    const toggle = page.locator('#cartouche-toggle');
    await expect(cartouche).toBeHidden();
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await atlasShare(page)).toBeGreaterThanOrEqual(0.75);

    await toggle.click();
    await expect(cartouche).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => {
      const box = (await cartouche.boundingBox())!;
      return box.y >= 0 && box.y + box.height <= 844;
    }).toBe(true);

    await page.locator('#search').fill('Zeus');
    await expect(page.locator('#search-list button').first()).toContainText('Zeus');
    await page.locator('#search').fill('');
    await expect(page.locator('#search-list button')).toHaveCount(0);

    for (const view of ['bridges', 'motifs', 'path', 'atlas']) {
      await page.locator(`.view[data-view="${view}"]`).click();
      await expect(page.locator(`.view[data-view="${view}"]`)).toHaveAttribute('aria-pressed', 'true');
    }

    await toggle.click();
    await expect(cartouche).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await atlasShare(page)).toBeGreaterThanOrEqual(0.75);
    expect(errors).toEqual([]);
  });
});

test.describe('on a 1440x900 desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the cartouche is shown beside the atlas with no toggle', async ({ page }) => {
    await enter(page);
    await expect(page.locator('#cartouche-toggle')).toBeHidden();
    await expect(page.locator('#cartouche')).toBeVisible();
    await expect(page.locator('#search')).toBeVisible();
    await expect.poll(async () => (await page.locator('#cartouche').boundingBox())!.x).toBe(18);
    expect((await page.locator('#cartouche').boundingBox())!.width).toBe(320);
    expect((await page.locator('#stage').boundingBox())!.x).toBe(350);
  });
});
