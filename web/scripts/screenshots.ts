// ABOUTME: Captures the explorer's key screens into docs/images for review and the Devpost gallery.
// ABOUTME: Needs the site served by `npx vite preview`; run with `node scripts/screenshots.ts`.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const url = process.env.URL ?? 'http://localhost:5198/world-myths-graph/';
const out = process.env.SHOTS ?? '../docs/images';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
await page.goto(url);
await page.locator('#enter').waitFor({ state: 'visible' });
await page.waitForFunction(() => !(document.querySelector('#enter') as HTMLButtonElement).disabled, null, { timeout: 120_000 });
await page.screenshot({ path: `${out}/1-splash.png` });
await page.locator('#enter').click();
await page.waitForTimeout(3800);
await page.screenshot({ path: `${out}/2-atlas.png` });
await page.locator('#search').fill(process.env.FIGURE ?? 'Zeus');
await page.locator('#search-list button').first().click();
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/3-figure.png` });
await page.locator('#card-close').click();
await page.locator('.view[data-view="motifs"]').click();
await page.locator('.motif-btn[data-motif="sun"]').click();
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/4-motif-sun.png` });
await page.locator('.view[data-view="bridges"]').click();
await page.locator('.bridges li button').first().click();
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/5-bridge.png` });
await browser.close();
console.log(`screenshots written to ${out}`);
