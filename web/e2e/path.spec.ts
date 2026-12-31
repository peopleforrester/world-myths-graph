// ABOUTME: End-to-end test of the Family path view at 1440x900 in Chrome: a prompt on the switch, then a labeled chain.
// ABOUTME: Runs Heracles to Hermes, Zeus to Odin and Zeus to Aten, checking the chain, the no-path message and the closed lists.
import { expect, test, type Page } from '@playwright/test';

import * as Q from '../src/queries.ts';

interface Rect { key: string; text: string; left: number; top: number; right: number; bottom: number }

const rectsMeet = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test.use({ viewport: { width: 1440, height: 900 } });

/** Type a name into a Family path field and pick the suggestion with this key, then check the list closed. */
async function pick(page: Page, field: 'from' | 'to', name: string, key: string) {
  await page.locator(`#path-${field}`).fill(name);
  const list = page.locator(`#path-${field}-list`);
  await expect(list).toBeVisible();
  await list.locator(`button[data-key="${key}"]`).click();
  await expect(page.locator(`#path-${field}`)).toHaveValue(name);
  await expect(list).toBeHidden();
  await expect(list.locator('li')).toHaveCount(0);
}

/** What the Family path canvas draws: each figure and link label in order, with its box, face and size. */
const drawnChain = (page: Page) => page.evaluate(() => {
  const rect = (el: Element) => {
    const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  };
  const box = (el: HTMLElement) => ({ key: el.dataset.key!, text: el.textContent!, ...rect(el) });
  const names = [...document.querySelectorAll<HTMLElement>('#path-view .chain-name')];
  const labels = [...document.querySelectorAll<HTMLElement>('#path-view .chain-link')];
  const all = [...names, ...labels];
  return {
    stage: rect(document.querySelector('#path-view')!),
    note: document.querySelector('#path-note')!.textContent,
    names: names.map(box),
    labels: labels.map(box),
    rels: labels.map((el) => el.dataset.rel!),
    lines: [...document.querySelectorAll<SVGLineElement>('#path-links line')].map((l) => [l.dataset.s!, l.dataset.e!]),
    fonts: all.map((el) => getComputedStyle(el).fontFamily),
    sizes: all.map((el) => parseFloat(getComputedStyle(el).fontSize)),
    fits: all.every((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
  };
});

type Drawn = Awaited<ReturnType<typeof drawnChain>>;

/** The chain reads in order, each link labeled and joined by a line, centered, apart and in readable sans-serif. */
function expectChain(seen: Drawn, names: [string, string][], words: string[]) {
  expect(seen.note).toBe('');
  expect(seen.names.map((n) => [n.key, n.text])).toEqual(names);
  expect(seen.labels.map((l) => l.text)).toEqual(words);
  expect(seen.lines).toEqual(names.slice(1).map(([k], i) => [names[i][0], k]));
  for (const f of seen.fonts) {
    expect(f).toContain('Alegreya Sans');
    expect(f).toMatch(/sans-serif$/);
  }
  for (const s of seen.sizes) expect(s).toBeGreaterThanOrEqual(12);
  expect(seen.fits).toBe(true);
  const all = [...seen.names, ...seen.labels];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      expect(rectsMeet(all[i], all[j]), `${all[i].text} and ${all[j].text} apart`).toBe(false);
    }
  }
  // Centered on the canvas: the drawing's middle within a few pixels of the stage's.
  const mid = (lo: number, hi: number) => (lo + hi) / 2;
  const x = mid(Math.min(...all.map((r) => r.left)), Math.max(...all.map((r) => r.right)));
  const y = mid(Math.min(...all.map((r) => r.top)), Math.max(...all.map((r) => r.bottom)));
  expect(Math.abs(x - mid(seen.stage.left, seen.stage.right))).toBeLessThan(3);
  expect(Math.abs(y - mid(seen.stage.top, seen.stage.bottom))).toBeLessThan(3);
}

test('Family path draws Heracles to Hermes and Zeus to Odin as labeled chains, and says when no path joins two figures', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('body')).toHaveClass(/pairs-on/);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const cypher = () => page.locator('#cypher-text').textContent();

  // The switch swaps the atlas for an empty canvas that asks for two figures.
  await page.locator('.view[data-view="path"]').click();
  await expect(page.locator('body')).toHaveClass(/\bpath\b/);
  await expect(page.locator('#atlas')).toBeHidden();
  await expect(page.locator('#roundels')).toBeHidden();
  await expect(page.locator('#path-view')).toBeVisible();
  await expect(page.locator('#path-note')).toHaveText(/^Pick a figure to start from/);
  await expect(page.locator('#path-view .chain-name')).toHaveCount(0);
  await expect.poll(cypher).toBe(Q.FAMILY_PATH);
  await expect(page.locator('#cypher-params')).toHaveText('');
  await expect(page.locator('#path-from-list')).toBeHidden();

  // Picking From closes its list, so the To field is clear to click.
  await pick(page, 'from', 'Heracles', 'Q122248');
  await expect(page.locator('#path-to')).toBeInViewport();
  await pick(page, 'to', 'Hermes', 'Q41484');
  await expect(page.locator('#cypher-params')).toHaveText('{"from":"Q122248","to":"Q41484"}');
  await expect.poll(cypher).toBe(Q.FAMILY_PATH);
  await expect(page.locator('#path-view .chain-name')).toHaveCount(3);
  expectChain(await drawnChain(page), [['Q122248', 'Heracles'], ['Q34201', 'Zeus'], ['Q41484', 'Hermes']], ['parent', 'parent']);
  await expect(page.locator('#path-result .path .eq')).toHaveText(['parent', 'parent']);
  await page.screenshot({ path: test.info().outputPath('path-heracles-hermes.png') });

  await pick(page, 'from', 'Zeus', 'Q34201');
  await pick(page, 'to', 'Odin', 'Q43610');
  await expect(page.locator('#cypher-params')).toHaveText('{"from":"Q34201","to":"Q43610"}');
  await expect(page.locator('#path-view .chain-name').first()).toHaveText('Zeus');
  await expect(page.locator('#path-view .chain-name').last()).toHaveText('Odin');
  expectChain(await drawnChain(page), [['Q34201', 'Zeus'], ['Q42952', 'Thor'], ['Q43610', 'Odin']], ['same figure', 'parent']);
  await page.screenshot({ path: test.info().outputPath('path-zeus-odin.png') });

  // Aten has no parent, consort or other telling in the graph, so no path reaches Aten.
  await pick(page, 'to', 'Aten', 'Q130227');
  await expect(page.locator('#cypher-params')).toHaveText('{"from":"Q34201","to":"Q130227"}');
  await expect(page.locator('#path-note')).toHaveText('No family path joins Zeus and Aten.');
  await expect(page.locator('#path-none')).toHaveText('No family path joins Zeus and Aten.');
  await expect(page.locator('#path-view .chain-name')).toHaveCount(0);
  await expect(page.locator('#path-links line')).toHaveCount(0);

  // A figure on the chain opens its card, and the atlas comes back on the Atlas switch.
  await pick(page, 'to', 'Hermes', 'Q41484');
  await page.locator('#path-view .chain-name[data-key="Q41484"]').click();
  await expect(page.locator('#card h2')).toHaveText('Hermes');
  await page.locator('.view[data-view="atlas"]').click();
  await expect(page.locator('#path-view')).toBeHidden();
  await expect(page.locator('#atlas')).toBeVisible();
  expect(errors).toEqual([]);
});
