// ABOUTME: Pure layout for the atlas (one roundel per pantheon on a continent board), a pantheon's family, the bridges and motifs.
// ABOUTME: The build bakes atlas positions; the page lays out a family or the bridges itself and fits it with familyScale.

export interface GraphFile {
  nodes: { label: string; key: string; props: Record<string, unknown> }[];
  rels: { type: string; start: string; end: string; props: Record<string, unknown> }[];
}

export interface Place {
  key: string;
  label: string;
  continent: string;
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

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Roundel extends Circle {
  text: string;
  label: Box;
}

export interface Bounds {
  x: [number, number];
  y: [number, number];
}

export interface Pair {
  s: string;
  e: string;
  shared: number;
}

/** Roundel label font size in graph units; the page scales it with the camera, as it does the roundels. */
export const LABEL_EM = 15;
/** A label's height and its horizontal padding plus border, in ems; style.css draws `.roundel-name` to match. */
export const LABEL_HEIGHT = 1.6;
export const LABEL_PAD = 1.3;
/** How far below the roundel's rim the label's center sits, in ems. */
export const LABEL_DROP = 0.35;
/** The ink and glow rings style.css draws outside a roundel's radius. */
export const RING = 6;
/** Clear space the layout keeps between any two roundels or labels. */
export const GAP = 10;
/** Pair edge widths in graph units: the thinnest, and the most the widest may reach. */
export const PAIR_MIN = 1.5;
export const PAIR_MAX = 26;

/**
 * Where each continent's cluster sits, read west to east like a map without claiming to be one:
 * the Americas, then Europe over Africa, then Asia over Oceania.
 */
const BOARD: Record<string, [number, number]> = {
  north_america: [-300, 150],
  south_america: [-280, -200],
  europe: [-60, 135],
  africa: [-35, -215],
  asia: [320, 110],
  oceania: [275, -240],
};
/** Graph units per degree for the offsets that keep a continent's cultures in their rough relative places. */
const GEO = 3;
/** Pull toward a culture's board cell, and the spring strength of the most-shared pair. */
const PULL = 0.02;
const SPRING = 0.5;
/** Room a spring leaves between two roundels' rings, so even the most-shared edge shows a stretch of its width. */
const SPRING_REST = 40;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Radius of a pantheon's roundel from its member count; the cube root keeps Greek from swallowing the board. */
export function roundelRadius(members: number): number {
  return 20 + 8 * Math.cbrt(members);
}

/** A conservative width for a label in Alegreya Sans Bold, in ems. */
export function labelWidthEm(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (ch === ' ') w += 0.25;
    else if (ch !== ch.toLowerCase()) w += 0.64;
    else w += 0.52;
  }
  return w;
}

/** The box a roundel's label takes, centered under the roundel and straddling its rim; y grows upward. */
export function labelBox(c: Circle, text: string): Box {
  const w = (labelWidthEm(text) + LABEL_PAD) * LABEL_EM;
  const h = LABEL_HEIGHT * LABEL_EM;
  const cy = c.y - c.r - LABEL_DROP * LABEL_EM;
  return { x0: c.x - w / 2, x1: c.x + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
}

/**
 * Where each figure lives: its own pantheon, or for a figure with none, the culture of a story it appears in.
 * Figures with neither are left out of the atlas.
 */
export function homes(graph: GraphFile): Map<string, string> {
  const toldIn = new Map(graph.rels.filter((r) => r.type === 'TOLD_IN').map((r) => [r.start, r.end]));
  const home = new Map<string, string>();
  for (const n of graph.nodes) if (n.label === 'Figure' && n.props.home) home.set(n.key, n.props.home as string);
  for (const r of graph.rels) {
    if (r.type === 'APPEARS_IN' && !home.has(r.start) && toldIn.has(r.end)) home.set(r.start, toldIn.get(r.end)!);
  }
  return home;
}

/** One place per culture that has figures, labeled with its pantheon's name where it has one. */
export function places(graph: GraphFile, home: Map<string, string>): Place[] {
  const members = new Map<string, number>();
  for (const h of home.values()) members.set(h, (members.get(h) ?? 0) + 1);
  const pantheonName = new Map(graph.nodes.filter((n) => n.label === 'Pantheon').map((n) => [n.key, String(n.props.name)]));
  return graph.nodes
    .filter((n) => n.label === 'Culture' && members.has(n.key))
    .map((c) => ({
      key: c.key, label: pantheonName.get(c.key) ?? String(c.props.name), continent: String(c.props.continent),
      lon: c.props.lon as number, lat: c.props.lat as number, members: members.get(c.key)!,
    }));
}

/** Shared figures per pair of homes: cross-culture SAME_FIGURE_AS edges, counted once per edge. */
export function pairs(graph: GraphFile, home: Map<string, string>): Pair[] {
  const counts = new Map<string, Pair>();
  for (const r of graph.rels) {
    if (r.type !== 'SAME_FIGURE_AS' || !r.props.cross) continue;
    const a = home.get(r.start);
    const b = home.get(r.end);
    if (!a || !b || a === b) continue;
    const [s, e] = a < b ? [a, b] : [b, a];
    const p = counts.get(`${s}|${e}`) ?? { s, e, shared: 0 };
    p.shared++;
    counts.set(`${s}|${e}`, p);
  }
  return [...counts.values()].sort((x, y) => y.shared - x.shared || x.s.localeCompare(y.s) || x.e.localeCompare(y.e));
}

type Vec = [number, number];

function boxPush(a: Box, b: Box, gap: number): Vec | null {
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + gap;
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + gap;
  if (ox <= 0 || oy <= 0) return null;
  if (ox < oy) return [(b.x0 + b.x1 >= a.x0 + a.x1 ? 1 : -1) * ox, 0];
  return [0, (b.y0 + b.y1 >= a.y0 + a.y1 ? 1 : -1) * oy];
}

/** How far to move a circle of radius `r` at (x, y) so it clears the box by `gap`; null when it already does. */
function circleBoxPush(x: number, y: number, r: number, box: Box, gap: number): Vec | null {
  const dx = x - Math.min(Math.max(x, box.x0), box.x1);
  const dy = y - Math.min(Math.max(y, box.y0), box.y1);
  const d = Math.hypot(dx, dy);
  const need = r + gap;
  if (d >= need) return null;
  if (d > 0) return [(dx / d) * (need - d), (dy / d) * (need - d)];
  const outs: Vec[] = [[-(x - box.x0 + need), 0], [box.x1 - x + need, 0], [0, -(y - box.y0 + need)], [0, box.y1 - y + need]];
  return outs.reduce((m, v) => (Math.hypot(...v) < Math.hypot(...m) ? v : m));
}

function circlePush(a: Circle, ra: number, b: Circle, rb: number, gap: number): Vec | null {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let d = Math.hypot(dx, dy);
  const need = ra + rb + gap;
  if (d >= need) return null;
  if (d === 0) {
    dx = 1;
    dy = 0;
    d = 1;
  }
  return [(dx / d) * (need - d), (dy / d) * (need - d)];
}

/** Every way roundel `b` clashes with roundel `a` (circle or label against circle or label), as moves for `b`. */
function clashes(a: Roundel, b: Roundel, gap: number): Vec[] {
  const out: Vec[] = [];
  const cc = circlePush(a, a.r + RING, b, b.r + RING, gap);
  if (cc) out.push(cc);
  const ab = circleBoxPush(b.x, b.y, b.r + RING, a.label, gap);
  if (ab) out.push(ab);
  const ba = circleBoxPush(a.x, a.y, a.r + RING, b.label, gap);
  if (ba) out.push([-ba[0], -ba[1]]);
  const ll = boxPush(a.label, b.label, gap);
  if (ll) out.push(ll);
  return out;
}

function move(n: { x: number; y: number; label: Box }, dx: number, dy: number) {
  n.x += dx;
  n.y += dy;
  n.label = { x0: n.label.x0 + dx, x1: n.label.x1 + dx, y0: n.label.y0 + dy, y1: n.label.y1 + dy };
}

/** Pairs of roundels whose circles or labels overlap, rings included; empty when the atlas is clean. */
export function overlaps(roundels: Roundel[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < roundels.length; i++) {
    for (let j = i + 1; j < roundels.length; j++) {
      if (clashes(roundels[i], roundels[j], 0).length) out.push([roundels[i].key, roundels[j].key]);
    }
  }
  return out;
}

function separate(nodes: Roundel[]): boolean {
  let moved = false;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      for (const [dx, dy] of clashes(nodes[i], nodes[j], GAP)) {
        move(nodes[i], -dx / 2, -dy / 2);
        move(nodes[j], dx / 2, dy / 2);
        moved = true;
      }
    }
  }
  return moved;
}

/** Push every other roundel out of the band each firm pair's edge fills at PAIR_MAX; true when any moved. */
function clearBands(nodes: Roundel[], firm: [Roundel, Roundel][]): boolean {
  let moved = false;
  for (const [a, b] of firm) {
    for (const c of nodes) {
      if (c === a || c === b) continue;
      const q = closestOnSegment(c, a, b);
      let dx = c.x - q.x;
      let dy = c.y - q.y;
      let d = Math.hypot(dx, dy);
      const need = c.r + RING + PAIR_MAX / 2 + GAP;
      if (d >= need) continue;
      if (d === 0) {
        dx = a.y - b.y;
        dy = b.x - a.x;
        d = Math.hypot(dx, dy);
      }
      move(c, (dx / d) * (need - d), (dy / d) * (need - d));
      moved = true;
    }
  }
  return moved;
}

/** The longitude of `lon` taken within half a turn of `ref`, so Hawaii sits east of New Zealand. */
function unwrap(lon: number, ref: number): number {
  return lon - 360 * Math.round((lon - ref) / 360);
}

/**
 * Lay the roundels out: each continent's cultures start at its board cell in their rough geographic order,
 * then collision pushes circles and labels apart, a weak pull keeps each near its start, and springs draw
 * pairs that share figures together by the square of their share of the most-shared pair. That pair also holds
 * at its rest length with every other roundel pushed off its edge, so the edge shows at full width.
 * Deterministic, and throws rather than return an atlas with any overlap or a covered widest edge.
 */
export function layoutAtlas(input: Place[], links: Pair[] = []): Roundel[] {
  const byContinent = new Map<string, Place[]>();
  for (const p of input) {
    if (!BOARD[p.continent]) throw new Error(`no board cell for continent ${p.continent} of ${p.key}`);
    byContinent.set(p.continent, [...(byContinent.get(p.continent) ?? []), p]);
  }
  const anchors = new Map<string, Vec>();
  for (const [continent, list] of byContinent) {
    const ref = list[0].lon;
    const lon = list.reduce((s, p) => s + unwrap(p.lon, ref), 0) / list.length;
    const lat = list.reduce((s, p) => s + p.lat, 0) / list.length;
    const [bx, by] = BOARD[continent];
    for (const p of list) anchors.set(p.key, [bx + (unwrap(p.lon, ref) - lon) * GEO, by + (p.lat - lat) * GEO]);
  }
  const nodes: Roundel[] = input.map((p) => {
    const [x, y] = anchors.get(p.key)!;
    const c = { key: p.key, x, y, r: roundelRadius(p.members) };
    return { ...c, text: p.label, label: labelBox(c, p.label) };
  });
  const at = new Map(nodes.map((n) => [n.key, n]));
  const springs = links.filter((l) => at.has(l.s) && at.has(l.e));
  const most = Math.max(1, ...springs.map((l) => l.shared));
  const firm = springs.filter((l) => l.shared * 2 >= most).map((l): [Roundel, Roundel] => [at.get(l.s)!, at.get(l.e)!]);
  for (let it = 0; it < 800; it++) {
    for (const n of nodes) {
      const [ax, ay] = anchors.get(n.key)!;
      move(n, (ax - n.x) * PULL, (ay - n.y) * PULL);
    }
    for (const l of springs) {
      const a = at.get(l.s)!;
      const b = at.get(l.e)!;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const slack = d - a.r - b.r - 2 * RING - GAP - SPRING_REST;
      // Springs only pull, except the most-shared pairs', which also push out to their rest so the edge shows.
      if (slack <= 0 && l.shared * 2 < most) continue;
      const k = SPRING * (l.shared / most) ** 2 * slack / d / 2;
      move(a, (b.x - a.x) * k, (b.y - a.y) * k);
      move(b, (a.x - b.x) * k, (a.y - b.y) * k);
    }
    separate(nodes);
    clearBands(nodes, firm);
  }
  for (let it = 0; it < 400; it++) {
    const pushed = separate(nodes);
    if (!clearBands(nodes, firm) && !pushed) break;
  }
  const left = overlaps(nodes);
  if (left.length) throw new Error(`atlas layout left overlaps: ${left.map((p) => p.join('/')).join(', ')}`);
  for (const [a, b] of firm) {
    if (clearWidth(a, b, nodes) < PAIR_MAX + GAP) throw new Error(`atlas layout left a roundel on the ${a.key}-${b.key} edge`);
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  return nodes.map((n) => {
    const c = { key: n.key, x: round(n.x), y: round(n.y), r: round(n.r) };
    return { ...c, text: n.text, label: labelBox(c, n.text) };
  });
}

/** The box the page fits its camera to at load: every roundel with its rings, and every label. */
export function atlasBounds(roundels: Roundel[]): Bounds {
  const xs = roundels.flatMap((n) => [n.x - n.r - RING, n.x + n.r + RING, n.label.x0, n.label.x1]);
  const ys = roundels.flatMap((n) => [n.y - n.r - RING, n.y + n.r + RING, n.label.y0, n.label.y1]);
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
}

type Point = { x: number; y: number };

function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Distance from point p to the segment ab. */
export function segmentDistance(p: Point, a: Point, b: Point): number {
  const q = closestOnSegment(p, a, b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** The widest band the segment between two roundels can have before it reaches any other roundel's rings. */
export function clearWidth(a: Circle, b: Circle, roundels: Circle[]): number {
  let room = Infinity;
  for (const c of roundels) {
    if (c.key === a.key || c.key === b.key) continue;
    room = Math.min(room, segmentDistance(c, a, b) - c.r - RING);
  }
  return 2 * room;
}

/**
 * Each pair's edge width: it grows with the square root of the shared count, from PAIR_MIN for one shared
 * figure to a cap for the most shared. The cap is PAIR_MAX or less, so the widest band covers no other roundel.
 */
export function pairWidths(list: Pair[], roundels: Circle[]): Map<string, number> {
  const at = new Map(roundels.map((c) => [c.key, c]));
  const end = (k: string) => {
    const c = at.get(k);
    if (!c) throw new Error(`pair end ${k} has no roundel`);
    return c;
  };
  const most = Math.max(1, ...list.map((p) => p.shared));
  let cap = PAIR_MAX;
  for (const p of list) if (p.shared === most) cap = Math.min(cap, clearWidth(end(p.s), end(p.e), roundels) - GAP);
  cap = Math.max(PAIR_MIN, cap);
  const out = new Map<string, number>();
  for (const p of list) {
    end(p.s);
    end(p.e);
    const t = most > 1 ? Math.sqrt((p.shared - 1) / (most - 1)) : 0;
    out.set(`${p.s}|${p.e}`, PAIR_MIN + (cap - PAIR_MIN) * t);
  }
  return out;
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

/** How many of a pantheon's figures the family view draws: the most a 1440x900 window shows at a readable size. */
export const FAMILY_LIMIT = 60;
/** A family name's font size in layout units; at a fit of 1 the page draws it at this many pixels. */
export const NAME_EM = 14;
/** The smallest a family name may be drawn, in pixels, and the most the page enlarges a small family. */
export const NAME_MIN_PX = 12;
export const FAMILY_MAX_SCALE = 1.2;
/** Clear space the family layout keeps between any two name boxes. */
export const NAME_GAP = 8;
/** Edge length a family link settles toward, and how far a child sits below its parent at least. */
const KIN_REST = 130;
const KIN_DROP = 70;

/** One figure of a pantheon's family core, with the children and consorts it has inside that core. */
export interface Kin {
  key: string;
  name: string;
  fame: number;
  children: string[];
  consorts: string[];
}

/** A drawn family name: its center and its pill-shaped box, in layout units with y growing downward. */
export interface Named {
  key: string;
  text: string;
  x: number;
  y: number;
  label: Box;
}

/** A family link to draw: a parent to a child, or two consorts. */
export interface KinLink {
  s: string;
  e: string;
  rel: 'PARENT_OF' | 'SPOUSE_OF';
}

/** The box a family name takes, centered on its point; style.css draws `.family-name` to match. */
export function nameBox(x: number, y: number, text: string): Box {
  const w = (labelWidthEm(text) + LABEL_PAD) * NAME_EM;
  const h = LABEL_HEIGHT * NAME_EM;
  return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
}

/** Each family link once, both ends in the core, parent links ahead of consort links. */
export function kinLinks(kin: Kin[]): KinLink[] {
  const keys = new Set(kin.map((k) => k.key));
  const seen = new Set<string>();
  const out: KinLink[] = [];
  for (const rel of ['PARENT_OF', 'SPOUSE_OF'] as const) {
    for (const k of kin) {
      for (const o of rel === 'PARENT_OF' ? k.children : k.consorts) {
        const id = rel === 'PARENT_OF' ? `${k.key}>${o}` : [k.key, o].sort().join('=');
        if (!keys.has(o) || o === k.key || seen.has(id)) continue;
        seen.add(id);
        out.push({ s: k.key, e: o, rel });
      }
    }
  }
  return out;
}

/** Pairs of family names whose boxes overlap; empty when the family view is clean. */
export function nameOverlaps(names: Named[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (boxPush(names[i].label, names[j].label, 0)) out.push([names[i].key, names[j].key]);
    }
  }
  return out;
}

/**
 * Lay a pantheon's family out as a node-link drawing of its names: the best known start at the center,
 * links pull kin together, a child settles below its parents, every name pushes the others off, and a weak
 * pull to the center keeps the drawing compact. The pull is twice as strong across as down, so the drawing comes
 * out about as tall as it is wide and fits the stage left of an open figure card as well as the whole stage.
 * Deterministic, and throws rather than return overlapping names.
 */
export function layoutFamily(kin: Kin[]): Named[] {
  const ranked = [...kin].sort((a, b) => b.fame - a.fame || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  const nodes: Named[] = ranked.map((k, i) => {
    const r = 46 * Math.sqrt(i + 0.5);
    const x = r * Math.cos(i * GOLDEN_ANGLE);
    const y = r * Math.sin(i * GOLDEN_ANGLE);
    return { key: k.key, text: k.name, x, y, label: nameBox(x, y, k.name) };
  });
  const at = new Map(nodes.map((n) => [n.key, n]));
  const links = kinLinks(ranked).map((l) => ({ ...l, a: at.get(l.s)!, b: at.get(l.e)! }));
  for (let it = 0; it < 500; it++) {
    for (const n of nodes) move(n, -n.x * 0.012, -n.y * 0.006);
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [a, b] = [nodes[i], nodes[j]];
        const dx = b.x - a.x || 1;
        const dy = b.y - a.y;
        const d2 = Math.max(dx * dx + dy * dy, 100);
        if (d2 > 400 * 400) continue;
        const k = 3200 / d2;
        move(a, -dx * k / Math.sqrt(d2), -dy * k / Math.sqrt(d2));
        move(b, dx * k / Math.sqrt(d2), dy * k / Math.sqrt(d2));
      }
    }
    for (const { a, b, rel } of links) {
      const d = Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1);
      const k = 0.04 * (d - KIN_REST) / d;
      move(a, (b.x - a.x) * k, (b.y - a.y) * k);
      move(b, (a.x - b.x) * k, (a.y - b.y) * k);
      const short = KIN_DROP - (b.y - a.y);
      if (rel === 'PARENT_OF' && short > 0) {
        move(a, 0, -short * 0.05);
        move(b, 0, short * 0.05);
      }
    }
    separateNames(nodes);
  }
  for (let it = 0; it < 400 && separateNames(nodes); it++);
  const left = nameOverlaps(nodes.map((n) => ({ ...n, label: nameBox(n.x, n.y, n.text) })));
  if (left.length) throw new Error(`family layout left overlaps: ${left.map((p) => p.join('/')).join(', ')}`);
  const round = (v: number) => Math.round(v * 10) / 10;
  return nodes.map((n) => {
    const [x, y] = [round(n.x), round(n.y)];
    return { key: n.key, text: n.text, x, y, label: nameBox(x, y, n.text) };
  });
}

function separateNames(nodes: Named[]): boolean {
  let moved = false;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const push = boxPush(nodes[i].label, nodes[j].label, NAME_GAP);
      if (!push) continue;
      move(nodes[i], -push[0] / 2, -push[1] / 2);
      move(nodes[j], push[0] / 2, push[1] / 2);
      moved = true;
    }
  }
  return moved;
}

/** Push apart any two bridged names closer than NAME_GAP, or CULTURE_GAP when they belong to different cultures. */
function separateCultures(nodes: Being[]): boolean {
  let moved = false;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const push = boxPush(nodes[i].label, nodes[j].label, nodes[i].home === nodes[j].home ? NAME_GAP : CULTURE_GAP);
      if (!push) continue;
      move(nodes[i], -push[0] / 2, -push[1] / 2);
      move(nodes[j], push[0] / 2, push[1] / 2);
      moved = true;
    }
  }
  return moved;
}

/** The box around every name of a family. */
export function familyBounds(names: Named[]): Bounds {
  const xs = names.flatMap((n) => [n.label.x0, n.label.x1]);
  const ys = names.flatMap((n) => [n.label.y0, n.label.y1]);
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
}

/** The scale that fits a family into a stage of the given size less its padding, never past FAMILY_MAX_SCALE. */
export function familyScale(b: Bounds, width: number, height: number, pad: number): number {
  const w = Math.max(b.x[1] - b.x[0], 1);
  const h = Math.max(b.y[1] - b.y[0], 1);
  return Math.min(FAMILY_MAX_SCALE, (width - 2 * pad) / w, (height - 2 * pad) / h);
}

/** How the page draws a name view in a stage of the given size: its familyScale, and the stage point the layout's
 *  origin lands on so the drawing sits centered. A name at layout x lands at ox + s * x. */
export function fitView(b: Bounds, width: number, height: number, pad: number): { s: number; ox: number; oy: number } {
  const s = familyScale(b, width, height, pad);
  return { s, ox: width / 2 - s * (b.x[0] + b.x[1]) / 2, oy: height / 2 - s * (b.y[0] + b.y[1]) / 2 };
}

/** One row of the BRIDGES statement: a figure and the figure another culture tells as the same being. */
export interface BridgeRow {
  a: string;
  aName: string;
  aHome: string;
  b: string;
  bName: string;
  bHome: string;
}

/** A bridged figure on the Bridges canvas: its name over its culture's, in a box of layout units, y growing downward. */
export interface Being extends Named {
  home: string;
  culture: string;
}

/** The culture line under a bridged name, in ems of the name; style.css draws `.being small` to match. */
export const CULTURE_EM = 0.72;
/** A bridged name's box height in ems: the name, the culture line under it, and padding. */
export const BEING_HEIGHT = 2.3;
/** Edge length a bridge settles toward, and the pull of each figure toward the middle of its culture. */
const BRIDGE_REST = 150;
const CULTURE_PULL = 0.15;
/** Clear space between two names of different cultures, wider than NAME_GAP so each culture reads as one group. */
const CULTURE_GAP = 26;

/** The box a bridged name takes, centered on its point; wide enough for the name or its culture, whichever is longer. */
export function beingBox(x: number, y: number, name: string, culture: string): Box {
  const w = (Math.max(labelWidthEm(name), CULTURE_EM * labelWidthEm(culture)) + LABEL_PAD) * NAME_EM;
  const h = BEING_HEIGHT * NAME_EM;
  return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
}

/**
 * Lay out the figures of the BRIDGES rows, each once however many bridges it has: a culture's figures start
 * together on a golden spiral of cultures, the most bridged culture in the middle, then each bridge pulls its two
 * figures toward one another, each figure is pulled toward the middle of its own culture, and every name pushes
 * the others off. `culture` names a figure's home. Deterministic, and throws rather than return overlapping names.
 */
export function layoutBridges(rows: BridgeRow[], culture: (home: string) => string): Being[] {
  const beings = new Map<string, { key: string; text: string; home: string; links: number }>();
  for (const r of rows) {
    for (const [key, text, home] of [[r.a, r.aName, r.aHome], [r.b, r.bName, r.bHome]]) {
      const b = beings.get(key) ?? { key, text, home, links: 0 };
      b.links++;
      beings.set(key, b);
    }
  }
  const weight = new Map<string, number>();
  for (const b of beings.values()) weight.set(b.home, (weight.get(b.home) ?? 0) + b.links);
  const homes = [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)! || a.localeCompare(b));
  const order = [...beings.values()].sort((a, b) => b.links - a.links || a.key.localeCompare(b.key));
  const placed = new Map<string, number>();
  const nodes: Being[] = order.map((b) => {
    const h = homes.indexOf(b.home);
    const [ar, at] = [220 * Math.sqrt(h), h * GOLDEN_ANGLE];
    const i = placed.get(b.home) ?? 0;
    placed.set(b.home, i + 1);
    const r = 40 * Math.sqrt(i);
    const x = 1.6 * ar * Math.cos(at) + 1.6 * r * Math.cos(i * GOLDEN_ANGLE);
    const y = ar * Math.sin(at) + r * Math.sin(i * GOLDEN_ANGLE);
    const c = culture(b.home);
    return { key: b.key, text: b.text, home: b.home, culture: c, x, y, label: beingBox(x, y, b.text, c) };
  });
  const at = new Map(nodes.map((n) => [n.key, n]));
  const links = rows.map((r) => [at.get(r.a)!, at.get(r.b)!] as const);
  for (let it = 0; it < 500; it++) {
    const middle = new Map<string, { x: number; y: number; n: number }>();
    for (const n of nodes) {
      const m = middle.get(n.home) ?? { x: 0, y: 0, n: 0 };
      middle.set(n.home, { x: m.x + n.x, y: m.y + n.y, n: m.n + 1 });
    }
    for (const n of nodes) {
      const m = middle.get(n.home)!;
      move(n, (m.x / m.n - n.x) * CULTURE_PULL - n.x * 0.004, (m.y / m.n - n.y) * CULTURE_PULL - n.y * 0.006);
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [a, b] = [nodes[i], nodes[j]];
        const dx = b.x - a.x || 1;
        const dy = b.y - a.y;
        const d2 = Math.max(dx * dx + dy * dy, 100);
        if (d2 > 400 * 400) continue;
        const k = (a.home === b.home ? 3200 : 9600) / d2;
        move(a, -dx * k / Math.sqrt(d2), -dy * k / Math.sqrt(d2));
        move(b, dx * k / Math.sqrt(d2), dy * k / Math.sqrt(d2));
      }
    }
    for (const [a, b] of links) {
      const d = Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1);
      const k = 0.01 * (d - BRIDGE_REST) / d;
      move(a, (b.x - a.x) * k, (b.y - a.y) * k);
      move(b, (a.x - b.x) * k, (a.y - b.y) * k);
    }
    separateCultures(nodes);
  }
  for (let it = 0; it < 400 && separateCultures(nodes); it++);
  const left = nameOverlaps(nodes.map((n) => ({ ...n, label: beingBox(n.x, n.y, n.text, n.culture) })));
  if (left.length) throw new Error(`bridges layout left overlaps: ${left.map((p) => p.join('/')).join(', ')}`);
  const round = (v: number) => Math.round(v * 10) / 10;
  return nodes.map((n) => {
    const [x, y] = [round(n.x), round(n.y)];
    return { key: n.key, text: n.text, home: n.home, culture: n.culture, x, y, label: beingBox(x, y, n.text, n.culture) };
  });
}

/** One name for a grouped canvas: a motif among the motifs, or a figure or telling among its culture's. */
export interface TileInput {
  key: string;
  text: string;
  sub: string;
  group: string;
  size: number;
}

/** A drawn tile: its name at `size` times NAME_EM over a smaller second line, in a box of layout units, y growing downward. */
export interface Tile extends Named {
  sub: string;
  group: string;
  size: number;
}

/** The box a tile takes, centered on its point: beingBox at `size` times the name em; style.css draws `.tile` to match. */
export function tileBox(x: number, y: number, text: string, sub: string, size: number): Box {
  const em = NAME_EM * size;
  const w = (Math.max(labelWidthEm(text), CULTURE_EM * labelWidthEm(sub)) + LABEL_PAD) * em;
  const h = BEING_HEIGHT * em;
  return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
}

/** Push apart any two tiles closer than NAME_GAP, or CULTURE_GAP when they belong to different groups. */
function separateGroups(nodes: Tile[]): boolean {
  let moved = false;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const push = boxPush(nodes[i].label, nodes[j].label, nodes[i].group === nodes[j].group ? NAME_GAP : CULTURE_GAP);
      if (!push) continue;
      move(nodes[i], -push[0] / 2, -push[1] / 2);
      move(nodes[j], push[0] / 2, push[1] / 2);
      moved = true;
    }
  }
  return moved;
}

/**
 * Lay out tiles in groups, as layoutBridges does without the links: a group's tiles start together on a golden
 * spiral of groups, the heaviest group in the middle and the largest tile first, then each tile is pulled toward
 * the middle of its group and every tile pushes the others off. Deterministic; throws when two tiles still overlap.
 */
export function layoutTiles(input: TileInput[]): Tile[] {
  const weight = new Map<string, number>();
  for (const t of input) weight.set(t.group, (weight.get(t.group) ?? 0) + t.size);
  const groups = [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)! || a.localeCompare(b));
  const order = [...input].sort((a, b) => b.size - a.size || a.key.localeCompare(b.key));
  const placed = new Map<string, number>();
  const nodes: Tile[] = order.map((t) => {
    const g = groups.indexOf(t.group);
    const [ar, at] = [220 * Math.sqrt(g), g * GOLDEN_ANGLE];
    const i = placed.get(t.group) ?? 0;
    placed.set(t.group, i + 1);
    const r = 40 * Math.sqrt(i);
    const x = 1.6 * ar * Math.cos(at) + 1.6 * r * Math.cos(i * GOLDEN_ANGLE);
    const y = ar * Math.sin(at) + r * Math.sin(i * GOLDEN_ANGLE);
    return { ...t, x, y, label: tileBox(x, y, t.text, t.sub, t.size) };
  });
  for (let it = 0; it < 500; it++) {
    const middle = new Map<string, { x: number; y: number; n: number }>();
    for (const n of nodes) {
      const m = middle.get(n.group) ?? { x: 0, y: 0, n: 0 };
      middle.set(n.group, { x: m.x + n.x, y: m.y + n.y, n: m.n + 1 });
    }
    for (const n of nodes) {
      const m = middle.get(n.group)!;
      move(n, (m.x / m.n - n.x) * CULTURE_PULL - n.x * 0.004, (m.y / m.n - n.y) * CULTURE_PULL - n.y * 0.006);
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [a, b] = [nodes[i], nodes[j]];
        const dx = b.x - a.x || 1;
        const dy = b.y - a.y;
        const d2 = Math.max(dx * dx + dy * dy, 100);
        if (d2 > 400 * 400) continue;
        const k = (a.group === b.group ? 3200 : 9600) / d2;
        move(a, -dx * k / Math.sqrt(d2), -dy * k / Math.sqrt(d2));
        move(b, dx * k / Math.sqrt(d2), dy * k / Math.sqrt(d2));
      }
    }
    separateGroups(nodes);
  }
  for (let it = 0; it < 400 && separateGroups(nodes); it++);
  const left = nameOverlaps(nodes.map((n) => ({ ...n, label: tileBox(n.x, n.y, n.text, n.sub, n.size) })));
  if (left.length) throw new Error(`tiles layout left overlaps: ${left.map((p) => p.join('/')).join(', ')}`);
  const round = (v: number) => Math.round(v * 10) / 10;
  return nodes.map((n) => {
    const [x, y] = [round(n.x), round(n.y)];
    return { key: n.key, text: n.text, sub: n.sub, group: n.group, size: n.size, x, y, label: tileBox(x, y, n.text, n.sub, n.size) };
  });
}

/** The word a family path's link is drawn with, by its relationship type. */
export const LINK_WORDS: Record<string, string> = { PARENT_OF: 'parent', SPOUSE_OF: 'spouse', SAME_FIGURE_AS: 'same figure' };
/** Length of line left showing on each side of a link's label, in layout units. */
const CHAIN_GAP = 22;

/** A family path's link: the two figures it joins, its type, and the label drawn halfway along it. */
export interface ChainLink {
  s: string;
  e: string;
  rel: string;
  label: Named;
}

/** A family path drawn as a chain: its figures in path order, and one labeled link between each two in turn. */
export interface Chain {
  names: Named[];
  links: ChainLink[];
}

/**
 * Lay a family path out as a chain of names read left to right, each link's label halfway between its figures. A
 * path too long for one row turns back on itself, row under row, at the row length that draws it largest on a
 * stage of the given size; a tie goes to fewer rows. Names and labels take nameBox boxes on a grid wide and tall
 * enough for the widest of each, centered on the origin. Throws when `rels` does not join the figures in turn.
 */
export function layoutChain(figures: { key: string; name: string }[], rels: string[], width: number, height: number, pad: number): Chain {
  if (figures.length === 0) throw new Error('a family path has at least one figure');
  if (rels.length !== figures.length - 1) {
    throw new Error(`a path of ${figures.length} figures has ${figures.length - 1} links, not ${rels.length}`);
  }
  const words = rels.map((r) => {
    const w = LINK_WORDS[r];
    if (!w) throw new Error(`no word for a family path link of type ${r}`);
    return w;
  });
  const wide = (text: string) => { const b = nameBox(0, 0, text); return b.x1 - b.x0; };
  const tall = LABEL_HEIGHT * NAME_EM;
  const nameW = Math.max(...figures.map((f) => wide(f.name)));
  const wordW = Math.max(0, ...words.map(wide));
  const col = nameW + wordW + 2 * CHAIN_GAP;
  const row = 2 * tall + 2 * CHAIN_GAP;
  const n = figures.length;
  const fit = (per: number): number => familyScale(
    { x: [0, (Math.min(per, n) - 1) * col + nameW], y: [0, (Math.ceil(n / per) - 1) * row + tall] }, width, height, pad);
  let per = n;
  for (let k = n - 1; k >= 1; k--) if (fit(k) > fit(per)) per = k;
  const at = figures.map((_, i) => {
    const r = Math.floor(i / per);
    return { x: (r % 2 === 0 ? i % per : per - 1 - (i % per)) * col, y: r * row };
  });
  const mid = words.map((_, i) => ({ x: (at[i].x + at[i + 1].x) / 2, y: (at[i].y + at[i + 1].y) / 2 }));
  const b = familyBounds([
    ...figures.map((f, i) => ({ key: f.key, text: f.name, ...at[i], label: nameBox(at[i].x, at[i].y, f.name) })),
    ...words.map((w, i) => ({ key: '', text: w, ...mid[i], label: nameBox(mid[i].x, mid[i].y, w) })),
  ]);
  const [cx, cy] = [(b.x[0] + b.x[1]) / 2, (b.y[0] + b.y[1]) / 2];
  const round = (v: number) => Math.round(v * 10) / 10;
  const named = (key: string, text: string, p: { x: number; y: number }): Named => {
    const [x, y] = [round(p.x - cx), round(p.y - cy)];
    return { key, text, x, y, label: nameBox(x, y, text) };
  };
  const names = figures.map((f, i) => named(f.key, f.name, at[i]));
  const links: ChainLink[] = words.map((text, i) => ({
    s: figures[i].key, e: figures[i + 1].key, rel: rels[i], label: named(`link-${i}`, text, mid[i]),
  }));
  const left = nameOverlaps([...names, ...links.map((l) => l.label)]);
  if (left.length) throw new Error(`chain layout left overlaps: ${left.map((p) => p.join('/')).join(', ')}`);
  return { names, links };
}
