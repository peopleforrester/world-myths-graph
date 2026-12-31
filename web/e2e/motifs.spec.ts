// ABOUTME: End-to-end test of the Motifs view at 1440x900 in Chrome: the canvas draws the motifs, then a pick's tellings.
// ABOUTME: Checks the drawn set leaves the atlas, the flood tellings match the list, by culture, in readable sans-serif names.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

import * as Q from '../src/queries.ts';

interface Rect { key: string; text: string; left: number; top: number; right: number; bottom: number }

// The roundel count comes from the snapshot under test, so the spec holds on the full graph and on the test fixture.
const snapshot = JSON.parse(readFileSync('public/data/myths-snapshot.json', 'utf8'));
const roundelCount = snapshot.nodes.Culture.filter((c: { x?: number }) => c.x !== undefined).length;

const rectsMeet = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test.use({ viewport: { width: 1440, height: 900 } });

/** What the Motifs canvas draws: each tile's key, group, name and box, with the face and size of its name. */
const drawnTiles = (page: Page) => page.evaluate(() => {
  const rect = (el: Element) => {
    const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  };
  const tiles = [...document.querySelectorAll<HTMLElement>('#motif-view .tile')];
  return {
    stage: rect(document.querySelector('#motif-view')!),
    motif: document.querySelector<HTMLElement>('#motif-view')!.dataset.motif,
    tiles: tiles.map((el) => ({
      key: el.dataset.key!, group: el.dataset.group!, text: el.querySelector('.tile-name')!.textContent!, ...rect(el),
    })),
    fonts: tiles.map((el) => getComputedStyle(el.querySelector('.tile-name')!).fontFamily),
    sizes: tiles.map((el) => parseFloat(getComputedStyle(el.querySelector('.tile-name')!).fontSize)),
    fontLoaded: tiles.length > 0 && document.fonts.check(`700 ${getComputedStyle(tiles[0]).fontSize} "Alegreya Sans"`),
    fits: tiles.every((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
  };
});

type Drawn = Awaited<ReturnType<typeof drawnTiles>>;

function expectReadable(seen: Drawn) {
  for (const f of seen.fonts) {
    expect(f).toContain('Alegreya Sans');
    expect(f).toMatch(/sans-serif$/);
  }
  expect(seen.fontLoaded).toBe(true);
  for (const s of seen.sizes) expect(s).toBeGreaterThanOrEqual(12);
  expect(seen.fits).toBe(true);
  for (const t of seen.tiles) {
    expect(t.left >= seen.stage.left && t.right <= seen.stage.right && t.top >= seen.stage.top
      && t.bottom <= seen.stage.bottom, `${t.text} inside the stage`).toBe(true);
  }
  for (let i = 0; i < seen.tiles.length; i++) {
    for (let j = i + 1; j < seen.tiles.length; j++) {
      const [a, b] = [seen.tiles[i], seen.tiles[j]];
      expect(rectsMeet(a, b), `${a.text} and ${b.text} apart`).toBe(false);
    }
  }
}

test('Motifs draws every motif on the switch, then the flood tellings by culture once the flood is picked', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('body')).toHaveClass(/pairs-on/);
  await page.waitForFunction(() => document.getAnimations().length === 0);

  // What the atlas draws: one roundel per pantheon and no figures, and no motif tiles.
  const atlas = await page.evaluate(() => ({
    roundels: [...document.querySelectorAll<HTMLElement>('.roundel:not(.off)')].map((el) => el.dataset.key!),
    figuresDrawn: document.querySelector<HTMLElement>('#atlas')!.dataset.figuresDrawn,
  }));
  expect(atlas.roundels.length).toBe(roundelCount);
  expect(atlas.figuresDrawn).toBe('0');
  await expect(page.locator('#motif-view')).toBeHidden();

  await page.locator('.view[data-view="motifs"]').click();
  await expect(page.locator('body')).toHaveClass(/\bmotifs\b/);
  await expect(page.locator('#atlas')).toBeHidden();
  await expect(page.locator('#roundels')).toBeHidden();
  await expect(page.locator('#motif-view')).toBeVisible();
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.MOTIFS);
  await expect(page.locator('#cypher-params')).toHaveText('');

  // Before any pick the canvas draws one tile per motif the sidebar lists, the heavier in larger type.
  const overview = await drawnTiles(page);
  expect(overview.motif).toBe('');
  const listed = await page.locator('.motif-btn').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.motif!));
  expect(listed.length).toBeGreaterThan(5);
  expect(overview.tiles.map((t) => t.key).sort()).toEqual([...listed].sort());
  expect(overview.tiles.map((t) => t.key).sort()).not.toEqual([...atlas.roundels].sort());
  const sizeOf = (k: string) => overview.sizes[overview.tiles.findIndex((t) => t.key === k)];
  expect(sizeOf(listed[0])).toBeGreaterThan(sizeOf(listed[listed.length - 1]));
  expectReadable(overview);

  await page.locator('.motif-btn[data-motif="flood"]').click();
  await expect(page.locator('#motif-view')).toHaveAttribute('data-motif', 'flood');
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.STORY_MOTIF);
  await expect(page.locator('#cypher-params')).toHaveText('{"key":"flood"}');
  await expect(page.locator('.motif-btn[data-motif="flood"]')).toHaveAttribute('aria-pressed', 'true');

  const tellings = await page.locator('#motif-result .tellings li').evaluateAll((els) => els.map((e) => ({
    key: (e as HTMLElement).dataset.story!, group: (e as HTMLElement).dataset.culture!,
    text: e.querySelector('.telling')!.textContent!,
  })));
  expect(tellings.length).toBeGreaterThan(1);
  const flood = await drawnTiles(page);
  const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
  expect(flood.tiles.map(({ key, group, text }) => ({ key, group, text })).sort(byKey)).toEqual([...tellings].sort(byKey));
  expect(new Set(flood.tiles.map((t) => t.group)).size).toBeGreaterThan(1);
  // A culture's tellings sit together: each one's nearest drawn neighbor is told by the same culture, where it has one.
  const center = (t: Rect) => [(t.left + t.right) / 2, (t.top + t.bottom) / 2];
  const shared = flood.tiles.filter((t) => flood.tiles.some((o) => o !== t && o.group === t.group));
  expect(shared.length).toBeGreaterThan(1);
  for (const t of shared) {
    const [x, y] = center(t);
    const nearest = flood.tiles.filter((o) => o !== t)
      .reduce((a, b) => (Math.hypot(center(b)[0] - x, center(b)[1] - y) < Math.hypot(center(a)[0] - x, center(a)[1] - y) ? b : a));
    expect(nearest.group, `${t.text} beside its own culture`).toBe(t.group);
  }
  expectReadable(flood);
  await page.screenshot({ path: test.info().outputPath('motifs-flood.png') });

  // Switching back to Motifs draws the motifs again.
  await page.locator('.view[data-view="motifs"]').click();
  await expect(page.locator('#motif-view')).toHaveAttribute('data-motif', '');
  await expect(page.locator('#motif-view .tile')).toHaveCount(listed.length);
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.MOTIFS);

  await page.locator('.view[data-view="atlas"]').click();
  await expect(page.locator('#motif-view')).toBeHidden();
  await expect(page.locator('#atlas')).toBeVisible();
  expect(errors).toEqual([]);
});
