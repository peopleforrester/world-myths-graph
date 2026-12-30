// ABOUTME: Tests the atlas layout on the full data/graph.json: roundels and labels never overlap and fit the load view.
// ABOUTME: Also covers pantheon-pair counting, edge widths and their cap, and the sunflower the page uses for a selection.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  atlasBounds, homes, LABEL_DROP, LABEL_EM, labelBox, layoutAtlas, pairs, pairWidths, places, PAIR_MIN, RING,
  roundelRadius, segmentDistance, sunflower, type Box, type Circle, type GraphFile, type Roundel,
} from '../src/layout.ts';

const graph = JSON.parse(readFileSync(new URL('../../data/graph.json', import.meta.url), 'utf8')) as GraphFile;
const home = homes(graph);
const cultures = places(graph, home);
const links = pairs(graph, home);
const atlas = layoutAtlas(cultures, links);

/** The atlas canvas at the default 1440x900 view: the window less the 350 px cartouche, and sigma's stage padding. */
const CANVAS = { w: 1440 - 350, h: 900, pad: 40 };
const fitScale = () => {
  const b = atlasBounds(atlas);
  return Math.min((CANVAS.w - 2 * CANVAS.pad) / (b.x[1] - b.x[0]), (CANVAS.h - 2 * CANVAS.pad) / (b.y[1] - b.y[0]));
};

const boxesMeet = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const circleMeetsBox = (c: Circle, r: number, b: Box) =>
  Math.hypot(c.x - Math.min(Math.max(c.x, b.x0), b.x1), c.y - Math.min(Math.max(c.y, b.y0), b.y1)) < r;
const within = (b: Box, bounds: { x: [number, number]; y: [number, number] }) =>
  b.x0 >= bounds.x[0] && b.x1 <= bounds.x[1] && b.y0 >= bounds.y[0] && b.y1 <= bounds.y[1];

describe('layoutAtlas on the full graph', () => {
  it('places one roundel for every culture with figures', () => {
    expect(atlas.map((r) => r.key).sort()).toEqual(cultures.map((c) => c.key).sort());
    expect(atlas.length).toBeGreaterThanOrEqual(33);
  });

  it('leaves no two roundels, rings included, overlapping', () => {
    for (let i = 0; i < atlas.length; i++) {
      for (let j = i + 1; j < atlas.length; j++) {
        const [a, b] = [atlas[i], atlas[j]];
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key}/${b.key}`).toBeGreaterThanOrEqual(a.r + b.r + 2 * RING);
      }
    }
  });

  it('keeps every label clear of every other label and every other roundel', () => {
    for (const a of atlas) {
      for (const b of atlas) {
        if (a === b) continue;
        expect(boxesMeet(a.label, b.label), `${a.key} label meets ${b.key} label`).toBe(false);
        expect(circleMeetsBox(b, b.r + RING, a.label), `${a.key} label meets ${b.key} roundel`).toBe(false);
      }
    }
  });

  it('puts every roundel and label inside the bounds the page fits at load', () => {
    const bounds = atlasBounds(atlas);
    for (const r of atlas) {
      const disc = { x0: r.x - r.r - RING, x1: r.x + r.r + RING, y0: r.y - r.r - RING, y1: r.y + r.r + RING };
      expect(within(disc, bounds), `${r.key} roundel`).toBe(true);
      expect(within(r.label, bounds), `${r.key} label`).toBe(true);
    }
  });

  it('fills the 1440x900 canvas and shows labels at a readable size there', () => {
    const b = atlasBounds(atlas);
    const s = fitScale();
    const filled = ((b.x[1] - b.x[0]) * s * (b.y[1] - b.y[0]) * s) / ((CANVAS.w - 2 * CANVAS.pad) * (CANVAS.h - 2 * CANVAS.pad));
    expect(filled).toBeGreaterThan(0.8);
    expect(LABEL_EM * s).toBeGreaterThanOrEqual(12);
    expect(LABEL_EM * s).toBeLessThan(16);
    expect(Math.min(...atlas.map((r) => r.r)) * s).toBeGreaterThanOrEqual(24);
  });

  it('reads west to east by continent without pretending to be a map', () => {
    const continent = new Map(cultures.map((c) => [c.key, c.continent]));
    const meanX = (keys: string[]) => {
      const xs = atlas.filter((r) => keys.includes(continent.get(r.key)!)).map((r) => r.x);
      return xs.reduce((s, x) => s + x, 0) / xs.length;
    };
    expect(meanX(['north_america', 'south_america'])).toBeLessThan(meanX(['europe', 'africa']));
    expect(meanX(['europe', 'africa'])).toBeLessThan(meanX(['asia', 'oceania']));
  });

  it('gives the same atlas for the same input', () => {
    expect(layoutAtlas(cultures, links)).toEqual(atlas);
  });
});

describe('pairs', () => {
  it('counts cross SAME_FIGURE_AS edges once per pair of homes, in either direction', () => {
    const tiny: GraphFile = {
      nodes: [
        { label: 'Figure', key: 'zeus', props: { home: 'greek' } },
        { label: 'Figure', key: 'hera', props: { home: 'greek' } },
        { label: 'Figure', key: 'jupiter', props: { home: 'roman' } },
        { label: 'Figure', key: 'juno', props: { home: 'roman' } },
        { label: 'Figure', key: 'tinia', props: { home: 'etruscan' } },
      ],
      rels: [
        { type: 'SAME_FIGURE_AS', start: 'zeus', end: 'jupiter', props: { cross: true } },
        { type: 'SAME_FIGURE_AS', start: 'juno', end: 'hera', props: { cross: true } },
        { type: 'SAME_FIGURE_AS', start: 'zeus', end: 'tinia', props: { cross: true } },
        { type: 'SAME_FIGURE_AS', start: 'zeus', end: 'hera', props: { cross: false } },
      ],
    };
    expect(pairs(tiny, homes(tiny))).toEqual([
      { s: 'greek', e: 'roman', shared: 2 },
      { s: 'etruscan', e: 'greek', shared: 1 },
    ]);
  });

  it('makes Greek and Roman the most shared pair of the full graph', () => {
    expect(links[0]).toMatchObject({ s: 'greek', e: 'roman' });
    expect(links[0].shared).toBeGreaterThan(links[1].shared);
  });
});

describe('pairWidths', () => {
  const widths = pairWidths(links, atlas);
  const width = (s: string, e: string) => widths.get(`${s}|${e}`)!;

  it('gives every pair one width that grows with its shared count', () => {
    expect(widths.size).toBe(links.length);
    const byCount = [...links].sort((a, b) => a.shared - b.shared);
    for (let i = 1; i < byCount.length; i++) {
      const [lo, hi] = [byCount[i - 1], byCount[i]];
      if (hi.shared > lo.shared) expect(width(hi.s, hi.e)).toBeGreaterThan(width(lo.s, lo.e));
      else expect(width(hi.s, hi.e)).toBeCloseTo(width(lo.s, lo.e));
    }
    expect(width(byCount[0].s, byCount[0].e)).toBe(PAIR_MIN);
  });

  it('caps the widest edge so its band covers no other roundel', () => {
    const [top] = links;
    const w = width(top.s, top.e);
    expect(w).toBeGreaterThan(8 * PAIR_MIN);
    const at = new Map(atlas.map((r) => [r.key, r]));
    for (const r of atlas) {
      if (r.key === top.s || r.key === top.e) continue;
      expect(segmentDistance(r, at.get(top.s)!, at.get(top.e)!) - r.r - RING, r.key).toBeGreaterThan(w / 2);
    }
  });

  it('refuses a pair whose end has no roundel', () => {
    expect(() => pairWidths([{ s: 'greek', e: 'atlantis', shared: 3 }], atlas)).toThrow(/atlantis/);
  });
});

describe('roundel geometry', () => {
  it('grows a roundel with its members', () => {
    expect(roundelRadius(1890)).toBeGreaterThan(roundelRadius(40));
    expect(roundelRadius(40)).toBeGreaterThan(roundelRadius(2));
  });

  it('centers a label under its roundel, straddling the rim', () => {
    const c: Roundel = { key: 'norse', x: 100, y: 50, r: 80, text: 'Norse', label: labelBox({ key: 'norse', x: 100, y: 50, r: 80 }, 'Norse') };
    expect((c.label.x0 + c.label.x1) / 2).toBeCloseTo(100);
    expect((c.label.y0 + c.label.y1) / 2).toBeCloseTo(50 - 80 - LABEL_DROP * LABEL_EM);
    expect(c.label.y1).toBeGreaterThan(c.y - c.r);
    expect(c.label.y0).toBeLessThan(c.y - c.r);
    expect(labelBox(c, 'Aboriginal Australian').x1 - labelBox(c, 'Aboriginal Australian').x0)
      .toBeGreaterThan(c.label.x1 - c.label.x0);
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
