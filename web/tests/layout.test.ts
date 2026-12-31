// ABOUTME: Tests the atlas layout on the full data/graph.json: roundels and labels never overlap and fit the load view.
// ABOUTME: Also covers pair counting, edge widths, the selection sunflower, each pantheon's family, the bridges, the motifs and a family path's chain.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  atlasBounds, beingBox, type Chain, FAMILY_LIMIT, familyBounds, familyScale, fitView, homes, kinLinks, LABEL_DROP, LABEL_EM, labelBox,
  layoutAtlas, layoutBridges, layoutChain, layoutFamily, layoutTiles, LINK_WORDS, NAME_EM, NAME_MIN_PX, nameBox, pairs, pairWidths, places, PAIR_MIN,
  RING, roundelRadius, segmentDistance, sunflower, tileBox, type BridgeRow, type Box, type Circle, type GraphFile, type Kin,
  type Roundel, type Tile, type TileInput,
} from '../src/layout.ts';

const graph = JSON.parse(readFileSync(new URL('../../data/graph.json', import.meta.url), 'utf8')) as GraphFile;
const home = homes(graph);
const cultures = places(graph, home);
const links = pairs(graph, home);
const atlas = layoutAtlas(cultures, links);

/** The atlas canvas at the default 1440x900 view: the window less the 350 px cartouche, and sigma's stage padding. */
const CANVAS = { w: 1440 - 350, h: 900, pad: 40 };
/** The same canvas with a figure card open: the card is 380 px wide, border included, and rests 18 px from the right. */
const BESIDE_CARD = { ...CANVAS, w: CANVAS.w - 380 - 18 };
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

/** A pantheon's family core as the PANTHEON_FAMILY statement picks it: kin first, the best known first. */
function familyCore(pantheon: string): Kin[] {
  const members = new Set(graph.rels.filter((r) => r.type === 'MEMBER_OF' && r.end === pantheon).map((r) => r.start));
  const fam = graph.rels.filter((r) => (r.type === 'PARENT_OF' || r.type === 'SPOUSE_OF')
    && members.has(r.start) && members.has(r.end));
  const kin = new Set(fam.flatMap((r) => [r.start, r.end]));
  const fig = new Map(graph.nodes.filter((n) => members.has(n.key)).map((n) => [n.key, n.props]));
  const fame = (k: string) => Number(fig.get(k)!.sitelinks ?? 0);
  const name = (k: string) => String(fig.get(k)!.name);
  const core = [...members]
    .sort((a, b) => Number(kin.has(b)) - Number(kin.has(a)) || fame(b) - fame(a)
      || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : a < b ? -1 : 1))
    .slice(0, FAMILY_LIMIT);
  const inCore = new Set(core);
  const out = (type: string, k: string) =>
    fam.filter((r) => r.type === type && r.start === k && inCore.has(r.end)).map((r) => r.end);
  return core.map((k) => ({ key: k, name: name(k), fame: fame(k), children: out('PARENT_OF', k), consorts: out('SPOUSE_OF', k) }));
}

const pantheonKeys = graph.nodes.filter((n) => n.label === 'Pantheon').map((n) => n.key);

describe('layoutFamily', () => {
  const greek = familyCore('greek');
  const drawn = layoutFamily(greek);

  it('draws the Greek core: Zeus among as many figures as the view holds, joined by family links', () => {
    expect(greek).toHaveLength(FAMILY_LIMIT);
    expect(greek.map((k) => k.name)).toContain('Zeus');
    expect(drawn.map((n) => n.key).sort()).toEqual(greek.map((k) => k.key).sort());
    expect(kinLinks(greek).length).toBeGreaterThan(FAMILY_LIMIT);
  });

  it('gives every Greek figure a distinct position and no two name boxes overlapping', () => {
    expect(new Set(drawn.map((n) => `${n.x},${n.y}`)).size).toBe(drawn.length);
    for (let i = 0; i < drawn.length; i++) {
      expect(drawn[i].label).toEqual(nameBox(drawn[i].x, drawn[i].y, drawn[i].text));
      for (let j = i + 1; j < drawn.length; j++) {
        expect(boxesMeet(drawn[i].label, drawn[j].label), `${drawn[i].text} and ${drawn[j].text}`).toBe(false);
      }
    }
  });

  it('lays out every pantheon without overlap, its names at 12 px or more on the 1440x900 canvas', () => {
    for (const key of pantheonKeys) {
      const core = familyCore(key);
      if (!core.length) continue;
      const names = layoutFamily(core);
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
          expect(boxesMeet(names[i].label, names[j].label), `${key}: ${names[i].text} and ${names[j].text}`).toBe(false);
        }
      }
      const scale = familyScale(familyBounds(names), CANVAS.w, CANVAS.h, CANVAS.pad);
      expect(NAME_EM * scale, key).toBeGreaterThanOrEqual(NAME_MIN_PX);
    }
  });

  it('draws every pantheon beside an open figure card with its names at 12 px or more, all left of the card', () => {
    expect(BESIDE_CARD.w).toBe(692);
    let drawnFamilies = 0;
    for (const key of pantheonKeys) {
      const core = familyCore(key);
      if (!core.length) continue;
      drawnFamilies++;
      const names = layoutFamily(core);
      const { s, ox, oy } = fitView(familyBounds(names), BESIDE_CARD.w, BESIDE_CARD.h, BESIDE_CARD.pad);
      expect(NAME_EM * s, key).toBeGreaterThanOrEqual(NAME_MIN_PX);
      for (const n of names) {
        const [left, right] = [ox + s * n.label.x0, ox + s * n.label.x1];
        const [top, bottom] = [oy + s * n.label.y0, oy + s * n.label.y1];
        expect(left >= 0 && right <= BESIDE_CARD.w && top >= 0 && bottom <= BESIDE_CARD.h,
          `${key}: ${n.text} at ${left.toFixed(0)}..${right.toFixed(0)} clear of the card at ${BESIDE_CARD.w}`).toBe(true);
      }
    }
    expect(drawnFamilies).toBe(pantheonKeys.length);
  });

  it('sets a child below its parent on most Greek parent links', () => {
    const at = new Map(drawn.map((n) => [n.key, n]));
    const parent = kinLinks(greek).filter((l) => l.rel === 'PARENT_OF');
    const below = parent.filter((l) => at.get(l.e)!.y > at.get(l.s)!.y);
    expect(below.length / parent.length).toBeGreaterThan(0.8);
  });

  it('gives the same drawing for the same family', () => {
    expect(layoutFamily(greek)).toEqual(drawn);
  });
});

describe('kinLinks', () => {
  it('keeps each link once, inside the core, parents first', () => {
    const kin: Kin[] = [
      { key: 'zeus', name: 'Zeus', fame: 9, children: ['hermes', 'heracles'], consorts: ['hera'] },
      { key: 'hera', name: 'Hera', fame: 8, children: [], consorts: ['zeus'] },
      { key: 'hermes', name: 'Hermes', fame: 7, children: [], consorts: [] },
    ];
    expect(kinLinks(kin)).toEqual([
      { s: 'zeus', e: 'hermes', rel: 'PARENT_OF' },
      { s: 'zeus', e: 'hera', rel: 'SPOUSE_OF' },
    ]);
  });
});

/** The rows the BRIDGES statement returns: cross SAME_FIGURE_AS edges, the best known pairs first, sixty of them. */
function bridgeRows(): BridgeRow[] {
  const fig = new Map(graph.nodes.filter((n) => n.label === 'Figure').map((n) => [n.key, n.props]));
  const fame = (k: string) => Number(fig.get(k)!.sitelinks ?? 0);
  return graph.rels
    .filter((r) => r.type === 'SAME_FIGURE_AS' && r.props.cross)
    .sort((x, y) => fame(y.start) + fame(y.end) - fame(x.start) - fame(x.end))
    .slice(0, 60)
    .map((r) => ({
      a: r.start, aName: String(fig.get(r.start)!.name), aHome: String(fig.get(r.start)!.home),
      b: r.end, bName: String(fig.get(r.end)!.name), bHome: String(fig.get(r.end)!.home),
    }));
}

describe('layoutBridges', () => {
  const rows = bridgeRows();
  const cultureName = new Map(graph.nodes.filter((n) => n.label === 'Culture').map((n) => [n.key, String(n.props.name)]));
  const culture = (home: string) => cultureName.get(home) ?? home;
  const drawn = layoutBridges(rows, culture);
  const at = new Map(drawn.map((n) => [n.key, n]));
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

  it('draws every bridged figure once, with its culture, and no other figure', () => {
    expect(rows).toHaveLength(60);
    const keys = new Set(rows.flatMap((r) => [r.a, r.b]));
    expect(drawn.map((n) => n.key).sort()).toEqual([...keys].sort());
    expect(at.get('Q34201')).toMatchObject({ text: 'Zeus', home: 'greek', culture: culture('greek') });
    expect(at.get('Q4649')).toMatchObject({ text: 'Jupiter', home: 'roman' });
  });

  it('keeps every name box apart, each wide enough for its name and its culture', () => {
    for (let i = 0; i < drawn.length; i++) {
      expect(drawn[i].label).toEqual(beingBox(drawn[i].x, drawn[i].y, drawn[i].text, drawn[i].culture));
      for (let j = i + 1; j < drawn.length; j++) {
        expect(boxesMeet(drawn[i].label, drawn[j].label), `${drawn[i].text} and ${drawn[j].text}`).toBe(false);
      }
    }
    const wide = beingBox(0, 0, 'Io', 'Aboriginal Australian');
    expect(wide.x1 - wide.x0).toBeGreaterThan(nameBox(0, 0, 'Io').x1 - nameBox(0, 0, 'Io').x0);
  });

  it('fits the 1440x900 canvas with names at 12 px or more', () => {
    const scale = familyScale(familyBounds(drawn), CANVAS.w, CANVAS.h, CANVAS.pad);
    expect(NAME_EM * scale).toBeGreaterThanOrEqual(NAME_MIN_PX);
  });

  it('keeps a culture together: most figures sit nearer the middle of their own culture than of any other', () => {
    const middle = new Map<string, { x: number; y: number }>();
    for (const home of new Set(drawn.map((n) => n.home))) {
      const own = drawn.filter((n) => n.home === home);
      middle.set(home, { x: own.reduce((s, n) => s + n.x, 0) / own.length, y: own.reduce((s, n) => s + n.y, 0) / own.length });
    }
    const nearest = drawn.filter((n) =>
      [...middle].every(([home, m]) => home === n.home || dist(n, middle.get(n.home)!) <= dist(n, m)));
    expect(nearest.length / drawn.length).toBeGreaterThan(0.8);
  });

  it('draws the two figures of a bridge closer than two figures picked at large', () => {
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const bridged = mean(rows.map((r) => dist(at.get(r.a)!, at.get(r.b)!)));
    const all = mean(drawn.flatMap((a, i) => drawn.slice(i + 1).map((b) => dist(a, b))));
    expect(bridged).toBeLessThan(all);
  });

  it('gives the same drawing for the same rows', () => {
    expect(layoutBridges(rows, culture)).toEqual(drawn);
  });
});

describe('layoutTiles', () => {
  const props = new Map(graph.nodes.map((n) => [n.key, n.props]));
  const cultureName = (key: string) => String(props.get(key)?.name ?? key);
  const motifs = graph.nodes.filter((n) => n.label === 'Motif');
  const weight = (m: string) => graph.rels.filter((r) => (r.type === 'EMBODIES' || r.type === 'HAS_MOTIF') && r.end === m).length;
  const most = Math.max(...motifs.map((m) => weight(m.key)));
  const overview: TileInput[] = motifs.map((m) => ({
    key: m.key, text: String(m.props.name), sub: `${weight(m.key)}`, group: String(m.props.type),
    size: 0.8 + 0.8 * Math.sqrt(weight(m.key) / most),
  }));
  const war: TileInput[] = graph.rels.filter((r) => r.type === 'EMBODIES' && r.end === 'war').map((r) => ({
    key: r.start, text: String(props.get(r.start)!.name), sub: cultureName(home.get(r.start)!), group: home.get(r.start)!, size: 1,
  }));
  const toldIn = new Map(graph.rels.filter((r) => r.type === 'TOLD_IN').map((r) => [r.start, r.end]));
  const flood: TileInput[] = graph.rels.filter((r) => r.type === 'HAS_MOTIF' && r.end === 'flood').map((r) => ({
    key: r.start, text: String(props.get(r.start)!.name), sub: cultureName(toldIn.get(r.start)!), group: toldIn.get(r.start)!, size: 1,
  }));
  const fits = (drawn: Tile[]) => {
    const scale = familyScale(familyBounds(drawn), CANVAS.w, CANVAS.h, CANVAS.pad);
    return NAME_EM * scale * Math.min(...drawn.map((t) => t.size));
  };
  const apart = (drawn: Tile[]) => {
    for (let i = 0; i < drawn.length; i++) {
      const t = drawn[i];
      expect(t.label).toEqual(tileBox(t.x, t.y, t.text, t.sub, t.size));
      for (let j = i + 1; j < drawn.length; j++) {
        expect(boxesMeet(t.label, drawn[j].label), `${t.text} and ${drawn[j].text}`).toBe(false);
      }
    }
  };

  it('draws every motif once, a heavier motif in a larger box, apart and readable on the 1440x900 canvas', () => {
    const drawn = layoutTiles(overview);
    expect(drawn.map((t) => t.key).sort()).toEqual(motifs.map((m) => m.key).sort());
    apart(drawn);
    const at = new Map(drawn.map((t) => [t.key, t]));
    const height = (k: string) => at.get(k)!.label.y1 - at.get(k)!.label.y0;
    expect(weight('war')).toBeGreaterThan(weight('rising'));
    expect(height('war')).toBeGreaterThan(height('rising'));
    expect(fits(drawn)).toBeGreaterThanOrEqual(NAME_MIN_PX);
  });

  it('sizes a tile box with its name or its second line, whichever is wider, times its size', () => {
    expect(tileBox(0, 0, 'Zeus', 'Greek', 1)).toEqual(beingBox(0, 0, 'Zeus', 'Greek'));
    const big = tileBox(0, 0, 'Zeus', 'Greek', 1.5);
    const one = tileBox(0, 0, 'Zeus', 'Greek', 1);
    expect(big.x1 - big.x0).toBeCloseTo(1.5 * (one.x1 - one.x0));
    expect(big.y1 - big.y0).toBeCloseTo(1.5 * (one.y1 - one.y0));
  });

  it('draws every flood telling once with its culture, apart and readable', () => {
    expect(flood).toHaveLength(7);
    const drawn = layoutTiles(flood);
    expect(drawn.map((t) => [t.key, t.text, t.group]).sort()).toEqual(flood.map((t) => [t.key, t.text, t.group]).sort());
    apart(drawn);
    expect(fits(drawn)).toBeGreaterThanOrEqual(NAME_MIN_PX);
  });

  it('keeps a culture together among the war figures: most sit nearer the middle of their own culture', () => {
    const drawn = layoutTiles(war);
    expect(drawn).toHaveLength(war.length);
    apart(drawn);
    expect(fits(drawn)).toBeGreaterThanOrEqual(NAME_MIN_PX);
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    const middle = new Map<string, { x: number; y: number }>();
    for (const g of new Set(drawn.map((t) => t.group))) {
      const own = drawn.filter((t) => t.group === g);
      middle.set(g, { x: own.reduce((s, t) => s + t.x, 0) / own.length, y: own.reduce((s, t) => s + t.y, 0) / own.length });
    }
    const nearest = drawn.filter((t) => [...middle].every(([g, m]) => g === t.group || dist(t, middle.get(t.group)!) <= dist(t, m)));
    expect(nearest.length / drawn.length).toBeGreaterThan(0.8);
  });

  it('gives the same drawing for the same tiles', () => {
    expect(layoutTiles(war)).toEqual(layoutTiles(war));
  });
});

describe('layoutChain', () => {
  const heracles = [{ key: 'Q122248', name: 'Heracles' }, { key: 'Q34201', name: 'Zeus' }, { key: 'Q41484', name: 'Hermes' }];
  const apart = (chain: Chain) => {
    const all = [...chain.names, ...chain.links.map((l) => l.label)];
    for (const n of all) expect(n.label).toEqual(nameBox(n.x, n.y, n.text));
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        expect(boxesMeet(all[i].label, all[j].label), `${all[i].text} and ${all[j].text}`).toBe(false);
      }
    }
  };
  const scaleOf = (chain: Chain) =>
    familyScale(familyBounds([...chain.names, ...chain.links.map((l) => l.label)]), CANVAS.w, CANVAS.h, CANVAS.pad);

  it('draws a short path as one row, left to right, each link labeled by its type between its two figures', () => {
    const chain = layoutChain(heracles, ['PARENT_OF', 'PARENT_OF'], CANVAS.w, CANVAS.h, CANVAS.pad);
    expect(chain.names.map((n) => n.text)).toEqual(['Heracles', 'Zeus', 'Hermes']);
    expect(chain.links.map((l) => [l.s, l.e, l.rel, l.label.text])).toEqual([
      ['Q122248', 'Q34201', 'PARENT_OF', 'parent'], ['Q34201', 'Q41484', 'PARENT_OF', 'parent'],
    ]);
    expect(new Set(chain.names.map((n) => n.y)).size).toBe(1);
    expect(chain.names[0].x).toBeLessThan(chain.names[1].x);
    expect(chain.names[1].x).toBeLessThan(chain.names[2].x);
    for (const [i, l] of chain.links.entries()) {
      expect(l.label.x).toBeGreaterThan(chain.names[i].label.x1);
      expect(l.label.x).toBeLessThan(chain.names[i + 1].label.x0);
    }
    apart(chain);
  });

  it('centers the chain on the origin', () => {
    const b = familyBounds([...layoutChain(heracles, ['PARENT_OF', 'PARENT_OF'], CANVAS.w, CANVAS.h, CANVAS.pad).names]);
    expect(Math.abs(b.x[0] + b.x[1])).toBeLessThan(1);
    expect(Math.abs(b.y[0] + b.y[1])).toBeLessThan(1);
  });

  it('names each relationship type plainly', () => {
    expect(LINK_WORDS).toEqual({ PARENT_OF: 'parent', SPOUSE_OF: 'spouse', SAME_FIGURE_AS: 'same figure' });
  });

  it('turns a long path back on itself in rows, apart and readable on the 1440x900 canvas', () => {
    const figures = Array.from({ length: 14 }, (_, i) => ({ key: `Q${i}`, name: `Figure number ${i}` }));
    const rels = figures.slice(1).map((_, i) => ['PARENT_OF', 'SPOUSE_OF', 'SAME_FIGURE_AS'][i % 3]);
    const chain = layoutChain(figures, rels, CANVAS.w, CANVAS.h, CANVAS.pad);
    expect(new Set(chain.names.map((n) => n.y)).size).toBeGreaterThan(1);
    apart(chain);
    expect(NAME_EM * scaleOf(chain)).toBeGreaterThanOrEqual(NAME_MIN_PX);
    // Each link's label sits halfway between the two figures it joins, so the line runs through it.
    const at = new Map(chain.names.map((n) => [n.key, n]));
    for (const l of chain.links) {
      expect(l.label.x).toBeCloseTo((at.get(l.s)!.x + at.get(l.e)!.x) / 2, 0);
      expect(l.label.y).toBeCloseTo((at.get(l.s)!.y + at.get(l.e)!.y) / 2, 0);
    }
  });

  it('draws a path of one figure alone, and refuses links that do not fit the figures or an unknown type', () => {
    const one = layoutChain([heracles[0]], [], CANVAS.w, CANVAS.h, CANVAS.pad);
    expect(one.names.map((n) => n.text)).toEqual(['Heracles']);
    expect(one.links).toEqual([]);
    expect(() => layoutChain(heracles, ['PARENT_OF'], CANVAS.w, CANVAS.h, CANVAS.pad)).toThrow(/2 links/);
    expect(() => layoutChain(heracles, ['PARENT_OF', 'MEMBER_OF'], CANVAS.w, CANVAS.h, CANVAS.pad)).toThrow(/MEMBER_OF/);
  });
});
