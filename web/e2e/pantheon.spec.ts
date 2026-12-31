// ABOUTME: End-to-end test of a pantheon's family view at 1440x900 in Chrome, opened by clicking its atlas roundel.
// ABOUTME: Checks only that pantheon's members are drawn, readable sans-serif and apart, that in every pantheon a name opens its card clear of them, still readable, and that Back then restores the atlas as loaded.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import { FAMILY_LIMIT } from '../src/layout.ts';
import * as Q from '../src/queries.ts';

interface Rect { left: number; top: number; right: number; bottom: number }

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
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const beside = await page.evaluate(() => {
    const rect = (el: Element) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    };
    return {
      card: rect(document.querySelector('#card')!),
      stage: rect(document.querySelector('#family')!),
      names: [...document.querySelectorAll<HTMLElement>('.family-name')].map((el) => ({
        text: el.textContent!, size: parseFloat(getComputedStyle(el).fontSize), ...rect(el),
      })),
    };
  });
  expect(beside.names.length).toBe(seen.names.length);
  for (const n of beside.names) {
    expect(n.size, `${n.text} at 12 px or more beside the card`).toBeGreaterThanOrEqual(12);
    expect(rectsMeet(n, beside.card), `${n.text} clear of the card`).toBe(false);
    expect(n.left >= beside.stage.left && n.top >= beside.stage.top && n.bottom <= beside.stage.bottom,
      `${n.text} inside the stage`).toBe(true);
  }
  await page.screenshot({ path: test.info().outputPath('greek-family.png') });

  await page.locator('#family-back').click();
  await expect(page.locator('#card')).toBeHidden();
  await expect(page.locator('#atlas')).toBeVisible();
  await expect(page.locator('#family')).toBeHidden();
  await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(atlas);
  expect(errors).toEqual([]);
});

for (const { key, name } of snapshot.nodes.Pantheon as { key: string; name: string }[]) {
  test(`the ${name} family keeps its names at 12 px or more and clear of an open figure card`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('./');
    await expect(page.locator('#enter')).toBeEnabled();
    await page.locator('#enter').click();
    await expect(page.locator('body')).toHaveClass(/pairs-on/);
    await page.waitForFunction(() => document.getAnimations().length === 0);

    const roundel = await page.locator(`.roundel[data-key="${key}"]`).boundingBox();
    if (!roundel) throw new Error(`the ${name} roundel is not on screen`);
    await page.mouse.click(roundel.x + roundel.width / 2, roundel.y + roundel.height / 2);
    await expect(page.locator('body')).toHaveClass(/\bfamily\b/);
    await expect(page.locator('#cypher-params')).toHaveText(JSON.stringify({ key }));
    const shut = await page.locator('.family-name').count();
    expect(shut, `${name} draws its family`).toBeGreaterThan(0);

    await page.locator('.family-name').first().click();
    await expect(page.locator('#card')).toHaveClass(/\bopen\b/);
    await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.FIGURE_CARD);
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const beside = await page.evaluate(() => {
      const rect = (el: Element) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      };
      return {
        card: rect(document.querySelector('#card')!),
        stage: rect(document.querySelector('#family')!),
        names: [...document.querySelectorAll<HTMLElement>('.family-name')].map((el) => ({
          text: el.textContent!, size: parseFloat(getComputedStyle(el).fontSize), ...rect(el),
        })),
      };
    });
    expect(beside.names.length, `${name} keeps every name beside the card`).toBe(shut);
    for (const n of beside.names) {
      expect(n.size, `${n.text} at 12 px or more beside the card`).toBeGreaterThanOrEqual(12);
      expect(rectsMeet(n, beside.card), `${n.text} clear of the card`).toBe(false);
      expect(n.left >= beside.stage.left && n.top >= beside.stage.top && n.bottom <= beside.stage.bottom,
        `${n.text} inside the stage`).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

test('after a card opened in each family, Back to the atlas shows every roundel where it was at load and each opens its family', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('body')).toHaveClass(/pairs-on/);
  await page.waitForFunction(() => document.getAnimations().length === 0);

  const roundels = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.roundel')].map((el) => {
    const b = el.getBoundingClientRect();
    return { key: el.dataset.key!, left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  }));
  const atLoad = new Map((await roundels()).map((r) => [r.key, r]));
  expect(atLoad.size).toBeGreaterThanOrEqual(snapshot.nodes.Pantheon.length);

  for (const { key, name } of snapshot.nodes.Pantheon as { key: string; name: string }[]) {
    const r = atLoad.get(key)!;
    await page.mouse.click((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    await expect(page.locator('body'), `clicking the ${name} roundel's center opens a family`).toHaveClass(/\bfamily\b/);
    await expect(page.locator('#cypher-params')).toHaveText(JSON.stringify({ key }));

    await page.locator('.family-name').first().click();
    await expect(page.locator('#card')).toHaveClass(/\bopen\b/);
    await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(Q.FIGURE_CARD);

    await page.locator('#family-back').click();
    await expect(page.locator('#atlas')).toBeVisible();
    await expect(page.locator('#family')).toBeHidden();
    await expect.poll(() => page.locator('#cypher-text').textContent()).toBe(atlas);
    await page.waitForFunction(() => document.getAnimations().length === 0);
    for (const now of await roundels()) {
      const was = atLoad.get(now.key)!;
      expect(now.left >= 0 && now.top >= 0 && now.right <= 1440 && now.bottom <= 900,
        `${now.key} roundel on screen after Back from the ${name} card`).toBe(true);
      for (const side of ['left', 'top', 'right', 'bottom'] as const) {
        expect(now[side], `${now.key} roundel ${side} where it was at load, after Back from the ${name} card`)
          .toBeCloseTo(was[side], 0);
      }
    }
  }
  expect(errors).toEqual([]);
});
