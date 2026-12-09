// ABOUTME: Pure layout for the atlas: pantheons at their homeland on an Equal Earth map, figures in a sunflower.
// ABOUTME: Used at build time by scripts/build-snapshot.ts, so the page opens on a finished picture.
import { geoEqualEarth } from 'd3-geo';

export interface Place {
  key: string;
  lon: number;
  lat: number;
  members: number;
}

export interface Circle {
  key: string;
  x: number;
  y: number;
  r: number;
}

/** Map width in graph units; heights follow the projection. */
export const MAP_WIDTH = 7000;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Radius of a pantheon's roundel from its member count. */
export function roundelRadius(members: number): number {
  return 45 + 7 * Math.sqrt(members);
}

/** Project each place with Equal Earth; y grows upward, as the graph renderer expects. */
export function project(places: Place[]): Circle[] {
  const proj = geoEqualEarth().scale(MAP_WIDTH / (2 * Math.PI * 0.8)).translate([0, 0]);
  return places.map((p) => {
    const xy = proj([p.lon, p.lat]);
    if (!xy) throw new Error(`cannot project ${p.key} at ${p.lon}, ${p.lat}`);
    return { key: p.key, x: xy[0], y: -xy[1], r: roundelRadius(p.members) };
  });
}

/**
 * Push overlapping circles apart until none overlap (with a gap), keeping each near its anchor.
 * Deterministic: the same input always gives the same output.
 */
export function relax(circles: Circle[], gap = 24, iterations = 600): Circle[] {
  const out = circles.map((c) => ({ ...c }));
  const anchors = circles.map((c) => ({ x: c.x, y: c.y }));
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        const min = a.r + b.r + gap;
        if (d >= min) continue;
        if (d === 0) {
          dx = 1;
          dy = 0;
          d = 1;
        }
        const push = (min - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
        moved = true;
      }
    }
    for (let i = 0; i < out.length; i++) {
      out[i].x += (anchors[i].x - out[i].x) * 0.01;
      out[i].y += (anchors[i].y - out[i].y) * 0.01;
    }
    if (!moved && it > 10) break;
  }
  return out;
}

/** Largest overlap between any two circles, gap excluded; zero when none overlap. */
export function maxOverlap(circles: Circle[]): number {
  let worst = 0;
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i];
      const b = circles[j];
      worst = Math.max(worst, a.r + b.r - Math.hypot(b.x - a.x, b.y - a.y));
    }
  }
  return worst;
}

/**
 * Place a pantheon's figures in a sunflower inside its roundel, the most famous at the center.
 * `ranked` is ordered most famous first.
 */
export function sunflower(center: Circle, ranked: string[]): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  const n = ranked.length;
  const inner = center.r * 0.86;
  ranked.forEach((key, i) => {
    const r = inner * Math.sqrt((i + 0.5) / Math.max(n, 1));
    const t = i * GOLDEN_ANGLE;
    out.set(key, { x: center.x + r * Math.cos(t), y: center.y + r * Math.sin(t) });
  });
  return out;
}
