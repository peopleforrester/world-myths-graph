// ABOUTME: End-to-end test of a pantheon's family view at 1440x900 in Chrome, opened by clicking its atlas roundel.
// ABOUTME: Checks only that pantheon's members are drawn, names are readable sans-serif and apart, and a name opens its card.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import { FAMILY_LIMIT } from '../src/layout.ts';
import * as Q from '../src/queries.ts';

interface Rect { key: string; left: number; top: number; right: number; bottom: number }

const snapshot = JSON.parse(readFileSync('public/data/myths-snapshot.json', 'utf8'));
const greek = new Set<string>(
  (snapshot.rels.MEMBER_OF as { s: string; e: string }[]).filter((r) => r.e === 'greek').map((r) => r.s),
);
// The view draws every member up to the statement's limit, on the full graph and on the test fixture alike.
const memberCount = Math.min(FAMILY_LIMIT, greek.size);
// Parent lines run parent to child; consort lines have no direction, so they are keyed by the sorted pair.
const kinId = (s: string, e: string, parent: boolean) => (parent ? `${s}>${e}` : [s, e].sort().join('='));
const expectedLinks = (drawn: Set<string>) => {
  const ids = new Set<string>();
  for (const [rel, parent] of [['PARENT_OF', true], ['SPOUSE_OF', false]] as const) {
    for (const r of snapshot.rels[rel] as { s: string; e: string }[]) {
      if (r.s !== r.e && drawn.has(r.s) && drawn.has(r.e)) ids.add(kinId(r.s, r.e, parent));
    }
  }
  return [...ids].sort();
};
const atlas = [Q.ATLAS_PANTHEONS, Q.ATLAS_CULTURES_ONLY, Q.ATLAS_FIGURES, Q.ATLAS_PAIRS].join('\n\n');
const rectsMeet = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test.use({ viewport: { width: 1440, height: 900 } });

test('clicking the Greek roundel draws the Greek family, readable, and a name opens its card', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('body')).toHaveClass(/pairs-on/);
  await page.waitForFunction(() => document.getAnimations().length === 0);

  const roundel = await page.locator('.roundel[data-key="greek"]').boundingBox();
  if (!roundel) throw new Error('the Greek roundel is not on screen');
  await page.mouse.click(roundel.x + roundel.width / 2, roundel.y + roundel.height / 2);

  await expect(page.locator('body')).toHaveClass(/\bfamily\b/);
  await expect(page.locator('#atlas')).toBeHidden();
  await expect(page.locator('.roundel[data-key="greek"]')).toBeHidden();
  await expect(page.locator('#family-back')).toBeVisible();
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.PANTHEON_FAMILY);
  await expect(page.locator('#cypher-params')).toHaveText('{"key":"greek"}');

  const seen = await page.evaluate(() => {
    const names = [...document.querySelectorAll<HTMLElement>('.family-name')];
    const rect = (el: Element) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    };
    return {
      stage: rect(document.querySelector('#family')!),
      names: names.map((el) => ({ key: el.dataset.key!, text: el.textContent!, ...rect(el) })),
      fonts: names.map((el) => getComputedStyle(el).fontFamily),
      sizes: names.map((el) => parseFloat(getComputedStyle(el).fontSize)),
      fontLoaded: document.fonts.check(`700 ${getComputedStyle(names[0]).fontSize} "Alegreya Sans"`),
      fits: names.every((el) => el.scrollWidth <= el.clientWidth),
      links: [...document.querySelectorAll<SVGLineElement>('#family-links line')]
        .map((l) => [l.dataset.s!, l.dataset.e!, l.classList.contains('parent') ? 'parent' : 'consort']),
    };
  });

  expect(seen.names.length).toBe(memberCount);
  expect(seen.names.map((n) => n.text)).toContain('Zeus');
  for (const n of seen.names) expect(greek.has(n.key), `${n.text} (${n.key}) is a Greek member`).toBe(true);
  const drawn = new Set(seen.names.map((n) => n.key));
  for (const [s, e] of seen.links) expect(drawn.has(s) && drawn.has(e), `${s} to ${e} joins two drawn names`).toBe(true);
  const lines = seen.links.map(([s, e, rel]) => kinId(s, e, rel === 'parent'));
  expect(lines.length).toBe(new Set(lines).size);
  expect(lines.sort()).toEqual(expectedLinks(drawn));
  expect(lines.length).toBeGreaterThan(0);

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

  await page.locator('.family-name[data-key="Q34201"]').click();
  await expect(page.locator('#card h2')).toHaveText('Zeus');
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.FIGURE_CARD);
  await page.screenshot({ path: test.info().outputPath('greek-family.png') });

  await page.locator('#family-back').click();
  await expect(page.locator('#card')).toBeHidden();
  await expect(page.locator('#atlas')).toBeVisible();
  await expect(page.locator('#family')).toBeHidden();
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(atlas);
  expect(errors).toEqual([]);
});
