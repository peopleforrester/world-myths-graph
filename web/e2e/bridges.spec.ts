// ABOUTME: End-to-end test of the Bridges view at 1440x900 in Chrome: the canvas draws only the bridged figures.
// ABOUTME: Checks one line per BRIDGES row, readable sans-serif names apart, a picked pair in focus and no stale card.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import * as Q from '../src/queries.ts';

interface Rect { key: string; left: number; top: number; right: number; bottom: number }
interface Figure { key: string; name: string }
interface Same { s: string; e: string; cross?: boolean }

// Counts and keys come from the snapshot under test, so the spec holds on the full graph and on the test fixture.
const snapshot = JSON.parse(readFileSync('public/data/myths-snapshot.json', 'utf8'));
const nameOf = new Map<string, string>((snapshot.nodes.Figure as Figure[]).map((f) => [f.key, f.name]));
const roundelCount = snapshot.nodes.Culture.filter((c: { x?: number }) => c.x !== undefined).length;
const crossRows = (snapshot.rels.SAME_FIGURE_AS as Same[]).filter((r) => r.cross);
const bridgeRows = Math.min(60, crossRows.length);
const zeusJupiter = crossRows.find((r) => nameOf.get(r.s) === 'Zeus' && nameOf.get(r.e) === 'Jupiter');
if (!zeusJupiter) throw new Error('the snapshot under test has no Zeus to Jupiter bridge');
const [zeus, jupiter] = [zeusJupiter.s, zeusJupiter.e];

const rectsMeet = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test.use({ viewport: { width: 1440, height: 900 } });

test('Bridges draws only the bridged figures, one line per pair, and a pick focuses Zeus and Jupiter', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('body')).toHaveClass(/pairs-on/);
  await page.waitForFunction(() => document.getAnimations().length === 0);

  // What the atlas draws: one roundel per pantheon and no figures.
  const atlas = await page.evaluate(() => ({
    roundels: [...document.querySelectorAll<HTMLElement>('.roundel:not(.off)')].map((el) => el.dataset.key!),
    figuresDrawn: document.querySelector<HTMLElement>('#atlas')!.dataset.figuresDrawn,
  }));
  expect(atlas.roundels.length).toBe(roundelCount);
  expect(atlas.figuresDrawn).toBe('0');

  await page.locator('#search').fill('Zeus');
  await page.locator('#search-list button').first().click();
  await expect(page.locator('#card h2')).toHaveText('Zeus');

  await page.locator('.view[data-view="bridges"]').click();
  await expect(page.locator('#card')).toBeHidden();
  await expect(page.locator('body')).toHaveClass(/\bbridges\b/);
  await expect(page.locator('#atlas')).toBeHidden();
  await expect(page.locator('#roundels')).toBeHidden();
  await expect(page.locator('.roundel').first()).toBeHidden();
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.BRIDGES);
  await expect(page.locator('#cypher-params')).toHaveText('');
  await expect(page.locator('.being').first()).toBeVisible();

  const seen = await page.evaluate(() => {
    const rect = (el: Element) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    };
    const names = [...document.querySelectorAll<HTMLElement>('.being')];
    return {
      stage: rect(document.querySelector('#bridge-view')!),
      listed: [...document.querySelectorAll<HTMLElement>('.bridges .bridge')].map((b) => [b.dataset.a!, b.dataset.b!]),
      names: names.map((el) => ({ key: el.dataset.key!, text: el.textContent!, ...rect(el) })),
      fonts: names.map((el) => getComputedStyle(el).fontFamily),
      sizes: names.map((el) => parseFloat(getComputedStyle(el).fontSize)),
      fontLoaded: document.fonts.check(`700 ${getComputedStyle(names[0]).fontSize} "Alegreya Sans"`),
      fits: names.every((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      lines: [...document.querySelectorAll<SVGLineElement>('#bridge-links line')].map((l) => [l.dataset.s!, l.dataset.e!]),
      otherLayers: document.querySelectorAll('.family-name').length,
    };
  });

  expect(seen.listed.length).toBe(bridgeRows);
  const listedFigures = [...new Set(seen.listed.flat())].sort();
  const drawn = seen.names.map((n) => n.key).sort();
  expect(drawn).toEqual(listedFigures);
  expect(drawn).not.toEqual([...atlas.roundels].sort());
  expect(seen.lines).toEqual(seen.listed);
  expect(seen.otherLayers).toBe(0);

  for (const f of seen.fonts) {
    expect(f).toContain('Alegreya Sans');
    expect(f).toMatch(/sans-serif$/);
  }
  expect(seen.fontLoaded).toBe(true);
  for (const s of seen.sizes) expect(s).toBeGreaterThanOrEqual(12);
  expect(seen.fits).toBe(true);
  for (const n of seen.names) {
    expect(n.left >= seen.stage.left && n.right <= seen.stage.right && n.top >= seen.stage.top
      && n.bottom <= seen.stage.bottom, `${n.text} inside the stage`).toBe(true);
  }
  for (let i = 0; i < seen.names.length; i++) {
    for (let j = i + 1; j < seen.names.length; j++) {
      const [a, b] = [seen.names[i], seen.names[j]];
      expect(rectsMeet(a, b), `${a.text} and ${b.text} apart`).toBe(false);
    }
  }

  // A card opened on the canvas does not outlive the next pick.
  const other = drawn.find((k) => k !== zeus && k !== jupiter);
  if (!other) throw new Error('Bridges draws no figure outside the Zeus and Jupiter pair');
  await page.locator(`.being[data-key="${other}"]`).click();
  await expect(page.locator('#card h2')).toHaveText(nameOf.get(other)!);
  const pair = page.locator(`.bridge[data-a="${zeus}"][data-b="${jupiter}"]`);
  await pair.click();
  await expect(page.locator('#card')).toBeHidden();
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.BRIDGES);

  await expect(pair).toHaveAttribute('aria-pressed', 'true');
  const on = page.locator('.being.on');
  await expect(on).toHaveCount(2);
  expect((await on.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).sort()).toEqual([zeus, jupiter].sort());
  await expect(page.locator('#bridge-links line.on')).toHaveCount(1);
  await expect(page.locator('#bridge-links line.on')).toHaveAttribute('data-s', zeus);
  await expect(page.locator('#bridge-links line.on')).toHaveAttribute('data-e', jupiter);
  await expect.poll(() => page.locator(`.being[data-key="${other}"]`).evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBeLessThan(0.5);
  await expect.poll(() => page.locator(`.being[data-key="${zeus}"]`).evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBe(1);

  // The focused line runs from Zeus's name to Jupiter's.
  const ends = await page.evaluate((keys) => {
    const center = (k: string) => {
      const b = document.querySelector(`.being[data-key="${k}"]`)!.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    };
    const o = document.querySelector('#bridge-links')!.getBoundingClientRect();
    const l = document.querySelector<SVGLineElement>('#bridge-links line.on')!;
    const at = (n: string) => Number(l.getAttribute(n));
    return { zeus: center(keys.zeus), jupiter: center(keys.jupiter),
      line: [o.left + at('x1'), o.top + at('y1'), o.left + at('x2'), o.top + at('y2')] };
  }, { zeus, jupiter });
  expect(Math.hypot(ends.line[0] - ends.zeus[0], ends.line[1] - ends.zeus[1])).toBeLessThan(2);
  expect(Math.hypot(ends.line[2] - ends.jupiter[0], ends.line[3] - ends.jupiter[1])).toBeLessThan(2);
  await page.screenshot({ path: test.info().outputPath('bridges-zeus-jupiter.png') });

  await page.locator('.view[data-view="atlas"]').click();
  await expect(page.locator('#bridge-view')).toBeHidden();
  await expect(page.locator('#atlas')).toBeVisible();
  await expect.poll(() => page.locator('#cypher-text').textContent())
    .toBe([Q.ATLAS_PANTHEONS, Q.ATLAS_CULTURES_ONLY, Q.ATLAS_FIGURES, Q.ATLAS_PAIRS].join('\n\n'));
  expect(errors).toEqual([]);
});
