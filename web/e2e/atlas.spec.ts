// ABOUTME: End-to-end test of the atlas at 1440x900 in Chrome: roundels and their labels clear of each other and on screen.
// ABOUTME: Also checks the canvas draws no figures and one count-scaled edge per pantheon pair, the widest clear of others.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

interface Rect { left: number; top: number; right: number; bottom: number }
interface Circle { key: string; x: number; y: number; r: number }

const snapshot = JSON.parse(readFileSync('public/data/myths-snapshot.json', 'utf8'));
const homeOf = new Map<string, string>(snapshot.nodes.Figure.map((f: { key: string; home: string }) => [f.key, f.home]));
const expectedPairs = new Map<string, number>();
for (const r of snapshot.rels.SAME_FIGURE_AS ?? []) {
  const a = homeOf.get(r.s);
  const b = homeOf.get(r.e);
  if (!r.cross || !a || !b || a === b) continue;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  expectedPairs.set(key, (expectedPairs.get(key) ?? 0) + 1);
}
const roundelCount = snapshot.nodes.Culture.filter((c: { x?: number }) => c.x !== undefined).length;

const inside = (r: Rect, box: Rect) =>
  r.left >= box.left && r.top >= box.top && r.right <= box.right && r.bottom <= box.bottom;
const rectsMeet = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const circleMeetsRect = (c: Circle, r: Rect) =>
  Math.hypot(c.x - Math.min(Math.max(c.x, r.left), r.right), c.y - Math.min(Math.max(c.y, r.top), r.bottom)) < c.r;
function segmentDistance(p: Circle, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy));
}

test.use({ viewport: { width: 1440, height: 900 } });

test('the atlas at 1440x900 draws pantheons and pair edges, every label readable and on screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.locator('#enter')).toBeEnabled();
  await page.locator('#enter').click();
  await expect(page.locator('body')).toHaveClass(/pairs-on/);
  await page.waitForFunction(() => document.getAnimations().length === 0);

  const seen = await page.evaluate(() => {
    const rect = (el: Element) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    };
    const labels = [...document.querySelectorAll<HTMLElement>('.roundel-name')];
    return {
      stage: rect(document.querySelector('#stage')!),
      roundels: [...document.querySelectorAll<HTMLElement>('.roundel')].map((el) => ({ key: el.dataset.key!, ...rect(el) })),
      labels: labels.map((el) => ({ key: el.parentElement!.dataset.key!, ...rect(el) })),
      fonts: labels.map((el) => getComputedStyle(el).fontFamily),
      fontLoaded: document.fonts.check(`700 ${getComputedStyle(labels[0]).fontSize} "Alegreya Sans"`),
      figuresDrawn: document.querySelector<HTMLElement>('#atlas')!.dataset.figuresDrawn,
      // Line ends are in the layer's own coordinates; shift them by the layer's offset into the page's.
      lines: [...document.querySelectorAll<SVGLineElement>('#pairs line')].map((l) => {
        const o = document.querySelector('#pairs')!.getBoundingClientRect();
        return {
          pair: l.dataset.pair!, shared: Number(l.dataset.shared), width: Number(l.getAttribute('stroke-width')),
          x1: o.left + Number(l.getAttribute('x1')), y1: o.top + Number(l.getAttribute('y1')),
          x2: o.left + Number(l.getAttribute('x2')), y2: o.top + Number(l.getAttribute('y2')),
        };
      }),
    };
  });
  const viewport = { left: 0, top: 0, right: 1440, bottom: 900 };

  expect(seen.roundels).toHaveLength(roundelCount);
  const circles: Circle[] = seen.roundels.map((r) => ({
    key: r.key, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, r: (r.right - r.left) / 2,
  }));
  for (const r of seen.roundels) {
    expect(inside(r, viewport), `${r.key} roundel inside the viewport`).toBe(true);
    expect(inside(r, seen.stage), `${r.key} roundel inside the atlas stage`).toBe(true);
  }
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const [a, b] = [circles[i], circles[j]];
      expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key} and ${b.key} roundels apart`).toBeGreaterThanOrEqual(a.r + b.r);
    }
  }

  expect(seen.labels).toHaveLength(roundelCount);
  for (const l of seen.labels) {
    expect(inside(l, viewport), `${l.key} label inside the viewport`).toBe(true);
    for (const c of circles) {
      if (c.key !== l.key) expect(circleMeetsRect(c, l), `${l.key} label clear of the ${c.key} roundel`).toBe(false);
    }
    for (const m of seen.labels) {
      if (m.key !== l.key) expect(rectsMeet(l, m), `${l.key} and ${m.key} labels apart`).toBe(false);
    }
  }
  for (const f of seen.fonts) {
    expect(f).toContain('Alegreya Sans');
    expect(f).toMatch(/sans-serif$/);
    expect(f).not.toContain('Grenze');
  }
  expect(seen.fontLoaded).toBe(true);

  expect(seen.figuresDrawn).toBe('0');
  expect(new Map(seen.lines.map((l) => [l.pair, l.shared]))).toEqual(expectedPairs);
  expect(seen.lines).toHaveLength(expectedPairs.size);
  const byCount = [...seen.lines].sort((a, b) => a.shared - b.shared);
  for (let i = 1; i < byCount.length; i++) {
    expect(byCount[i].width, `${byCount[i].pair} at least as wide as ${byCount[i - 1].pair}`)
      .toBeGreaterThanOrEqual(byCount[i - 1].width);
    if (byCount[i].shared > byCount[i - 1].shared) expect(byCount[i].width).toBeGreaterThan(byCount[i - 1].width);
  }
  const widest = byCount[byCount.length - 1];
  const [s, e] = widest.pair.split('|');
  for (const c of circles) {
    if (c.key === s || c.key === e) continue;
    expect(segmentDistance(c, widest.x1, widest.y1, widest.x2, widest.y2) - c.r, `${widest.pair} edge clear of ${c.key}`)
      .toBeGreaterThan(widest.width / 2);
  }
  expect(errors).toEqual([]);
});
