// ABOUTME: Tests the atlas layout: projection orientation, overlap removal and the sunflower placement.
// ABOUTME: Pure functions only; the build script and the page share them.
import { describe, expect, it } from 'vitest';
import { maxOverlap, project, relax, roundelRadius, sunflower } from '../src/layout.ts';

describe('project', () => {
  it('puts the north above the south and the east right of the west', () => {
    const [athens, sydney, lima] = project([
      { key: 'greek', lon: 23, lat: 38.5, members: 300 },
      { key: 'aboriginal', lon: 133, lat: -25, members: 20 },
      { key: 'inca', lon: -72, lat: -13.5, members: 10 },
    ]);
    expect(athens.y).toBeGreaterThan(sydney.y);
    expect(sydney.x).toBeGreaterThan(athens.x);
    expect(lima.x).toBeLessThan(athens.x);
    expect(athens.r).toBe(roundelRadius(300));
  });
});

describe('relax', () => {
  it('removes every overlap between roundels that start on top of each other', () => {
    const circles = project([
      { key: 'greek', lon: 23, lat: 38.5, members: 330 },
      { key: 'roman', lon: 12.5, lat: 41.9, members: 470 },
      { key: 'etruscan', lon: 11.8, lat: 42.2, members: 56 },
    ]);
    expect(maxOverlap(circles)).toBeGreaterThan(0);
    const out = relax(circles);
    expect(maxOverlap(out)).toBeLessThanOrEqual(0);
    expect(relax(circles)).toEqual(out);
  });
});

describe('sunflower', () => {
  it('keeps every figure inside its roundel and the most famous nearest the center', () => {
    const c = { key: 'norse', x: 100, y: 50, r: 200 };
    const pos = sunflower(c, ['odin', 'thor', 'loki', 'freyja', 'baldr']);
    const dist = (k: string) => Math.hypot(pos.get(k)!.x - c.x, pos.get(k)!.y - c.y);
    for (const k of pos.keys()) expect(dist(k)).toBeLessThan(c.r);
    expect(dist('odin')).toBeLessThan(dist('baldr'));
  });
});
