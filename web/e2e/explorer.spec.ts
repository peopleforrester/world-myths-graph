// ABOUTME: End-to-end test of the built explorer in Chrome: Relate loads the snapshot, then each view works.
// ABOUTME: Asserts on what Relate returned in the page, read from the screen and the Cypher panel.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import * as Q from '../src/queries.ts';

const snapshot = JSON.parse(readFileSync('public/data/myths-snapshot.json', 'utf8'));
const pantheonCount = snapshot.nodes.Pantheon.length;
const figureCount = snapshot.nodes.Figure.length;

test('Relate loads the myths in the page and every view answers from it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');

  await expect(page.locator('#enter')).toBeEnabled();
  await expect(page.locator('#load-stage')).toContainText(`${figureCount} figures from ${pantheonCount} pantheons`);
  await page.locator('#enter').click();
  await expect(page.locator('#splash')).toBeHidden();
  await expect(page.locator('.roundel')).toHaveCount(snapshot.nodes.Culture.filter((c: { x?: number }) => c.x !== undefined).length);

  await page.locator('#search').fill('Zeus');
  await page.locator('#search-list button').first().click();
  await expect(page.locator('#card h2')).toHaveText('Zeus');
  await expect(page.locator('#card .elsewhere .chip').first()).toBeVisible();
  await page.locator('#cypher-toggle').click();
  await expect(page.locator('#cypher-meta')).toContainText('in this browser tab');

  await page.locator('.view[data-view="bridges"]').click();
  await expect(page.locator('.bridges li').first()).toBeVisible();

  await page.locator('.view[data-view="motifs"]').click();
  await page.locator('.motif-btn[data-motif="flood"]').click();
  await expect(page.locator('#motif-result .tellings li').first()).toBeVisible();

  await page.locator('.view[data-view="path"]').click();
  await page.locator('#path-from').fill('Heracles');
  await page.locator('#path-from-list button').first().click();
  await page.locator('#path-to').fill('Hermes');
  await page.locator('#path-to-list button').first().click();
  await expect(page.locator('#path-result .path li').first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('two children with one name get distinct chips that each open their own card', async ({ page }) => {
  await page.goto('./');
  await page.locator('#enter').click();
  await page.locator('#search').fill('Zeus');
  await page.locator('#search-list button').first().click();
  await expect(page.locator('#card h2')).toHaveText('Zeus');

  const children = page.locator('#card .chips[data-rel="children"] .chip');
  await expect(children.filter({ hasText: 'Sarpedon' })).toHaveCount(2);
  // innerText is empty while the card is still hidden at the start of its slide in.
  await expect(page.locator('#card')).toBeVisible();
  const texts = await children.allInnerTexts();
  expect(new Set(texts).size).toBe(texts.length);

  const keys = await children.filter({ hasText: 'Sarpedon' }).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key));
  for (const key of keys) {
    await page.locator(`#card .chips[data-rel="children"] .chip[data-key="${key}"]`).click();
    await expect(page.locator('#card h2')).toHaveText('Sarpedon');
    await expect(page.locator('#card .card-source')).toContainText(`${key} on Wikidata`);
    await page.locator('#card .chips[data-rel="parents"] .chip[data-key="Q34201"]').click();
    await expect(page.locator('#card h2')).toHaveText('Zeus');
  }
});

test('every mode switch closes the card and shows its own Cypher', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await page.locator('#enter').click();
  await expect(page.locator('#splash')).toBeHidden();
  const cypher = () => page.locator('#cypher-text').textContent();
  const atlas = [Q.ATLAS_PANTHEONS, Q.ATLAS_CULTURES_ONLY, Q.ATLAS_FIGURES, Q.ATLAS_PAIRS].join('\n\n');
  await expect.poll(cypher).toBe(atlas);

  const modes: [string, string][] = [
    ['bridges', Q.BRIDGES], ['motifs', Q.MOTIFS], ['path', Q.FAMILY_PATH], ['atlas', atlas],
  ];
  for (const [mode, statement] of modes) {
    await page.locator('#search').fill('Zeus');
    await page.locator('#search-list button').first().click();
    await expect(page.locator('#card h2')).toHaveText('Zeus');
    await expect(page.locator('#card')).toBeVisible();
    await expect.poll(cypher).toBe(Q.FIGURE_CARD);

    await page.locator(`.view[data-view="${mode}"]`).click();
    await expect(page.locator('#card')).toBeHidden();
    await expect.poll(cypher).toBe(statement);
    await expect(page.locator('#cypher-params')).toHaveText('');
  }

  await page.locator('.view[data-view="bridges"]').click();
  await page.locator('.bridges li button').first().click();
  await expect.poll(cypher).toBe(Q.BRIDGES);

  await page.locator('.view[data-view="motifs"]').click();
  await page.locator('.motif-btn[data-motif="flood"]').click();
  await expect.poll(cypher).toBe(Q.STORY_MOTIF);
  await expect(page.locator('#cypher-params')).toHaveText('{"key":"flood"}');

  expect(errors).toEqual([]);
});

test('a second visit reopens the store from OPFS without reloading it', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.reload();
  await expect(page.locator('#load-stage')).toContainText('already in this browser');
});
