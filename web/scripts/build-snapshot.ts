// ABOUTME: Builds public/data/myths-snapshot.json from data/graph.json: lays out the atlas and groups rows.
// ABOUTME: Run with `node scripts/build-snapshot.ts`; the page loads the result into Relate in the browser.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { project, relax, sunflower, type Place } from '../src/layout.ts';

interface GNode { label: string; key: string; props: Record<string, unknown> }
interface GRel { type: string; start: string; end: string; props: Record<string, unknown> }

const graph = JSON.parse(readFileSync(process.env.GRAPH ?? join('..', 'data', 'graph.json'), 'utf8')) as {
  nodes: GNode[]; rels: GRel[]; meta: Record<string, unknown>;
};

const byLabel = (label: string) => graph.nodes.filter((n) => n.label === label);
const figures = byLabel('Figure');
const cultures = byLabel('Culture');
const pantheonKeys = new Set(byLabel('Pantheon').map((p) => p.key));

// A figure with no pantheon home but a part in a story lives with the story's culture.
const toldIn = new Map(graph.rels.filter((r) => r.type === 'TOLD_IN').map((r) => [r.start, r.end]));
const home = new Map<string, string>();
for (const f of figures) if (f.props.home) home.set(f.key, f.props.home as string);
for (const r of graph.rels) {
  if (r.type === 'APPEARS_IN' && !home.has(r.start) && toldIn.has(r.end)) {
    home.set(r.start, toldIn.get(r.end)!);
  }
}
const placed = figures.filter((f) => home.has(f.key));
const dropped = figures.length - placed.length;

const members = new Map<string, string[]>();
for (const f of placed) {
  const h = home.get(f.key)!;
  members.set(h, [...(members.get(h) ?? []), f.key]);
}
const places: Place[] = cultures
  .filter((c) => members.has(c.key))
  .map((c) => ({ key: c.key, lon: c.props.lon as number, lat: c.props.lat as number,
    members: members.get(c.key)!.length }));
const circles = new Map(relax(project(places), 56).map((c) => [c.key, c]));

const fame = new Map(figures.map((f) => [f.key, (f.props.sitelinks as number) ?? 0]));
const name = new Map(figures.map((f) => [f.key, String(f.props.name)]));
const pos = new Map<string, { x: number; y: number }>();
for (const [key, keys] of members) {
  const ranked = [...keys].sort((a, b) => fame.get(b)! - fame.get(a)! || name.get(a)!.localeCompare(name.get(b)!));
  for (const [k, p] of sunflower(circles.get(key)!, ranked)) pos.set(k, p);
}

const round = (v: number) => Math.round(v * 10) / 10;
const nodes: Record<string, Record<string, unknown>[]> = {};
const add = (label: string, row: Record<string, unknown>) => (nodes[label] ??= []).push(row);
for (const n of graph.nodes) {
  if (n.label === 'Figure') {
    const p = pos.get(n.key);
    if (!p) continue;
    add('Figure', { key: n.key, ...n.props, home: home.get(n.key), x: round(p.x), y: round(p.y) });
  } else if (n.label === 'Culture') {
    const c = circles.get(n.key);
    add('Culture', { key: n.key, ...n.props, ...(c ? { x: round(c.x), y: round(c.y), r: round(c.r) } : {}) });
  } else if (n.label === 'Pantheon') {
    const c = circles.get(n.key)!;
    add('Pantheon', { key: n.key, ...n.props, x: round(c.x), y: round(c.y), r: round(c.r),
      art: `art/${n.key}.webp`, members: members.get(n.key)?.length ?? 0 });
  } else {
    add(n.label, { key: n.key, ...n.props });
  }
}
const kept = new Set(Object.values(nodes).flat().map((n) => `${n.key}`));
const rels: Record<string, Record<string, unknown>[]> = {};
for (const r of graph.rels) {
  if (!kept.has(r.start) || !kept.has(r.end)) continue;
  (rels[r.type] ??= []).push({ s: r.start, e: r.end, ...r.props });
}

const body = JSON.stringify({ nodes, rels });
const version = createHash('sha256').update(body).digest('hex').slice(0, 10);
const out = process.env.OUT ?? join('public', 'data', 'myths-snapshot.json');
mkdirSync(join(out, '..'), { recursive: true });
writeFileSync(out,
  JSON.stringify({ version, meta: graph.meta, nodes, rels }));
const counts = Object.entries(nodes).map(([k, v]) => `${k} ${v.length}`).join(', ');
console.log(`snapshot ${version}: ${counts}; ${Object.values(rels).flat().length} relationships;`
  + ` ${dropped} figures with no home left out; pantheons without roundel art:`
  + ` ${[...pantheonKeys].filter((k) => !members.has(k)).join(', ') || 'none'}`);
