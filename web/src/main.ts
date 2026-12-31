// ABOUTME: The explorer page: splash, the painted atlas of pantheons, a pantheon's family tree, the bridges, the motifs, a family path and the card.
// ABOUTME: Every figure, link and list on screen comes from Cypher run by Relate inside this page.
import '@fontsource/grenze-gotisch/600.css';
import '@fontsource/grenze-gotisch/800.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/700.css';
import './style.css';

import Graph from 'graphology';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import { pathCurved, pathLine } from 'sigma/rendering';

import { CONTINENT_COLOR, GOLD, nodeSize } from './palette.ts';
import { Engine, type Envelope } from './engine.ts';
import {
  atlasBounds, FAMILY_LIMIT, familyBounds, fitView, kinLinks, labelBox, LABEL_EM, layoutBridges, layoutChain, layoutFamily,
  layoutTiles, LINK_WORDS, NAME_EM, pairWidths, type BridgeRow, type Kin, type Named, type Pair, type Roundel, type TileInput,
} from './layout.ts';
import * as Q from './queries.ts';

type Row = Record<string, unknown>;
/** A relationship to draw while a selection is shown: start figure, end figure, type. */
type Link = [string, string, string];
interface PairEdge extends Pair { width: number; el: SVGLineElement }
interface Pantheon {
  key: string; name: string; continent: string; continentName: string; place: string;
  x: number; y: number; r: number; art: string; members: number;
}

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing element ${sel}`);
  return el;
};
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const BASE = import.meta.env.BASE_URL;
const SVG = 'http://www.w3.org/2000/svg';

const engine = new Engine();
const graph = new Graph({ multi: false, type: 'directed', allowSelfLoops: false });
const pantheons = new Map<string, Pantheon>();
const continentOf = new Map<string, string>();
const pairEdges: PairEdge[] = [];
/** Roundel labels never grow past this, however far the camera zooms in. */
const LABEL_MAX_PX = 20;
let renderer: Sigma | null = null;

const state = {
  focus: null as Set<string> | null,
  focusLabels: null as Set<string> | null,
  hidden: new Set<string>(),
};

// ---------- Cypher panel ----------
// A view's Cypher: the statements behind what is on screen, their parameters and Relate's answers to them.
interface Shown { statements: string[]; params?: Record<string, unknown>; runs: Envelope[] }

function showCypher({ statements, params, runs }: Shown) {
  const rows = runs.reduce((n, r) => n + r.rows.length, 0);
  const ms = runs.reduce((n, r) => n + r.ms, 0);
  $('#cypher-text').textContent = statements.join('\n\n');
  $('#cypher-params').textContent = params ? JSON.stringify(params) : '';
  $('#cypher-meta').textContent = runs.length
    ? `${rows} rows in ${ms.toFixed(1)} ms, in this browser tab`
    : 'Not run yet';
}

// The atlas statements in the order they run; the Atlas view shows all four.
const ATLAS_STATEMENTS = [Q.ATLAS_PANTHEONS, Q.ATLAS_CULTURES_ONLY, Q.ATLAS_FIGURES, Q.ATLAS_PAIRS];
let atlasShown: Shown = { statements: ATLAS_STATEMENTS, runs: [] };
// What the current mode or its last sidebar pick shows beneath the figure card.
let base: Shown = atlasShown;

// ---------- Splash and load ----------
async function boot() {
  $('#splash').style.backgroundImage = `url(${BASE}art/splash.webp)`;
  const bar = $('#load-bar');
  const stage = $('#load-stage');
  try {
    const opened = await engine.open((done, total, s) => {
      bar.style.width = `${Math.round((done / total) * 100)}%`;
      stage.textContent = `${s}… ${Math.round((done / total) * 100)}%`;
    });
    bar.style.width = '100%';
    const c = (await engine.query(Q.COUNTS)).rows[0];
    stage.textContent = opened.cached
      ? `${c.figures} figures from ${c.pantheons} pantheons, already in this browser`
      : `${c.figures} figures from ${c.pantheons} pantheons, loaded into Relate`;
    atlasShown = base = await buildAtlas();
    showCypher(base);
    const enter = $<HTMLButtonElement>('#enter');
    enter.disabled = false;
    enter.focus();
    enter.onclick = () => openAtlas();
  } catch (e) {
    stage.textContent = `The graph could not load: ${(e as Error).message}. Reload the page in Chrome.`;
    $('#splash').classList.add('failed');
    throw e;
  }
}

function openAtlas() {
  document.body.classList.add('entered');
  if (reduced) return;
  renderer?.getCamera().setState({ x: 0.5, y: 0.5, ratio: 2.2 });
  renderer?.getCamera().animate({ ratio: 1 }, { duration: 1600, easing: 'cubicOut' });
  window.setTimeout(() => document.body.classList.add('pairs-on'), 2300);
}

// ---------- Atlas ----------
async function buildAtlas(): Promise<Shown> {
  const runs: Envelope[] = [];
  for (const s of ATLAS_STATEMENTS) runs.push(await engine.query(s));
  const [pantheonRun, cultureRun, figureRun, pairRun] = runs;
  for (const p of pantheonRun.rows as unknown as Pantheon[]) {
    pantheons.set(p.key, p);
    continentOf.set(p.key, p.continent);
  }
  for (const c of cultureRun.rows) {
    continentOf.set(String(c.key), String(c.continent));
    pantheons.set(String(c.key), { key: String(c.key), name: String(c.name), continent: String(c.continent),
      continentName: '', place: '', x: Number(c.x), y: Number(c.y), r: Number(c.r), art: '', members: 0 });
  }
  // Figures wait in the graph unseen; the atlas draws them only for a selection.
  for (const f of figureRun.rows) {
    const home = String(f.home);
    graph.addNode(String(f.key), {
      x: Number(f.x), y: Number(f.y), label: String(f.name), home, kind: f.kind,
      size: nodeSize(Number(f.fame ?? 0)), color: CONTINENT_COLOR[continentOf.get(home) ?? ''] ?? '#fff3e0',
    });
  }
  const roundels: Roundel[] = [...pantheons.values()].map((p) => {
    const c = { key: p.key, x: p.x, y: p.y, r: p.r };
    return { ...c, text: p.name, label: labelBox(c, p.name) };
  });
  const pairs: Pair[] = pairRun.rows.map((r) => ({
    s: String(r.s), e: String(r.e), shared: Number(r.shared),
  }));
  const widths = pairWidths(pairs, roundels);
  renderer = new Sigma(graph, $('#atlas'), {
    primitives: { edges: { paths: [pathLine(), pathCurved({ curvature: 0.35 })] } },
    styles: {
      nodes: {
        ...DEFAULT_STYLES.nodes,
        labelFont: 'Alegreya Sans', labelSize: 15, labelColor: '#fff3e0',
        backdropColor: '#12071a', backdropBorderColor: GOLD, backdropBorderWidth: 2,
        backdropShadowColor: 'rgba(255,201,74,0.6)', backdropShadowBlur: 18,
      },
      edges: { ...DEFAULT_STYLES.edges, path: { attribute: 'path', defaultValue: 'straight' } },
    },
    settings: {
      labelRenderedSizeThreshold: 9, stagePadding: 40, labelDensity: 0.6, minCameraRatio: 0.03, maxCameraRatio: 4,
    },
    nodeReducer: (key, data, attrs) => {
      if (!state.focus?.has(key) || state.hidden.has(continentOf.get(String(attrs.home)) ?? '')) {
        return { ...data, visibility: 'hidden' };
      }
      return { ...data, labelVisibility: state.focusLabels?.has(key) ? 'visible' : 'auto', zIndex: 2 };
    },
    edgeReducer: (key, data) => {
      const hide = graph.extremities(key).some((n) =>
        state.hidden.has(continentOf.get(graph.getNodeAttribute(n, 'home')) ?? ''));
      return hide ? { ...data, visibility: 'hidden' } : data;
    },
  });
  renderer.setCustomBBox(atlasBounds(roundels));
  buildRoundels(pairs, widths);
  renderer.on('clickNode', ({ node }) => void switchView({ card: node }));
  renderer.on('clickStage', ({ event }) => {
    const hit = roundelAt(event.x, event.y);
    if (hit) void switchView({ pantheon: hit });
    else clearFocus();
  });
  renderer.on('enterNode', () => ($('#atlas').style.cursor = 'pointer'));
  renderer.on('leaveNode', () => ($('#atlas').style.cursor = ''));
  renderer.on('moveBody', ({ event }) => ($('#atlas').style.cursor = roundelAt(event.x, event.y) ? 'pointer' : ''));
  renderer.on('afterProcess', countDrawn);
  renderer.on('afterRender', placeRoundels);
  renderer.refresh();
  return { statements: ATLAS_STATEMENTS, runs };
}

/** Record on the canvas how many figures it draws, so a reader of the page can check the atlas holds none. */
function countDrawn() {
  let n = 0;
  graph.forEachNode((k) => {
    if (renderer?.getNodeDisplayData(k)?.visibility !== 'hidden') n++;
  });
  $('#atlas').dataset.figuresDrawn = String(n);
}

function buildRoundels(pairs: Pair[], widths: Map<string, number>) {
  const layer = $('#roundels');
  const svg = document.createElementNS(SVG, 'svg');
  svg.id = 'pairs';
  for (const p of pairs) {
    const el = document.createElementNS(SVG, 'line');
    el.dataset.pair = `${p.s}|${p.e}`;
    el.dataset.shared = String(p.shared);
    el.innerHTML = `<title>${esc(pantheons.get(p.s)?.name)} and ${esc(pantheons.get(p.e)?.name)} share ${p.shared} ${p.shared === 1 ? 'figure' : 'figures'}</title>`;
    svg.appendChild(el);
    pairEdges.push({ ...p, width: widths.get(`${p.s}|${p.e}`)!, el });
  }
  layer.appendChild(svg);
  if (reduced) document.body.classList.add('pairs-on');
  const order = ['europe', 'africa', 'asia', 'north_america', 'south_america', 'oceania'];
  for (const p of pantheons.values()) {
    const el = document.createElement('div');
    el.className = `roundel ${p.art ? '' : 'bare'}`;
    el.dataset.key = p.key;
    el.dataset.continent = p.continent;
    el.style.setProperty('--glow', CONTINENT_COLOR[p.continent] ?? GOLD);
    el.style.setProperty('--delay', `${300 + order.indexOf(p.continent) * 260}ms`);
    if (p.art) el.style.backgroundImage = `url(${BASE}${p.art})`;
    el.innerHTML = `<span class="roundel-name">${esc(p.name)}</span>`;
    layer.appendChild(el);
  }
}

/** The pantheon whose roundel or label is under a point of the atlas canvas, if it has art and is shown. */
function roundelAt(x: number, y: number): string | null {
  if (!renderer) return null;
  const unit = Math.abs(renderer.graphToViewport({ x: 1, y: 0 }).x - renderer.graphToViewport({ x: 0, y: 0 }).x);
  // Labels are measured on the page; sigma gives the point relative to the canvas.
  const box = $('#atlas').getBoundingClientRect();
  const [px, py] = [x + box.left, y + box.top];
  for (const p of pantheons.values()) {
    if (!p.art || state.hidden.has(p.continent)) continue;
    const c = renderer.graphToViewport({ x: p.x, y: p.y });
    if (Math.hypot(x - c.x, y - c.y) <= p.r * unit) return p.key;
    const label = document.querySelector(`.roundel[data-key="${p.key}"] .roundel-name`)?.getBoundingClientRect();
    if (label && px >= label.left && px <= label.right && py >= label.top && py <= label.bottom) return p.key;
  }
  return null;
}

function placeRoundels() {
  if (!renderer) return;
  const unit = Math.abs(renderer.graphToViewport({ x: 1, y: 0 }).x - renderer.graphToViewport({ x: 0, y: 0 }).x);
  $('#roundels').style.setProperty('--label', `${Math.min(LABEL_EM * unit, LABEL_MAX_PX)}px`);
  const at = new Map<string, { x: number; y: number }>();
  for (const el of document.querySelectorAll<HTMLElement>('.roundel')) {
    const p = pantheons.get(el.dataset.key!)!;
    const c = renderer.graphToViewport({ x: p.x, y: p.y });
    const r = p.r * unit;
    at.set(p.key, c);
    el.style.transform = `translate(${c.x - r}px, ${c.y - r}px)`;
    el.style.width = el.style.height = `${2 * r}px`;
    el.classList.toggle('off', state.hidden.has(p.continent));
  }
  for (const p of pairEdges) {
    const a = at.get(p.s)!;
    const b = at.get(p.e)!;
    p.el.setAttribute('x1', a.x.toFixed(1));
    p.el.setAttribute('y1', a.y.toFixed(1));
    p.el.setAttribute('x2', b.x.toFixed(1));
    p.el.setAttribute('y2', b.y.toFixed(1));
    p.el.setAttribute('stroke-width', (p.width * unit).toFixed(2));
    p.el.classList.toggle('off', state.hidden.has(continentOf.get(p.s) ?? '') || state.hidden.has(continentOf.get(p.e) ?? ''));
  }
}

function setFocus(nodes: string[] | null, links: Link[] = [], labels: string[] | null = nodes) {
  state.focus = nodes ? new Set(nodes) : null;
  state.focusLabels = labels ? new Set(labels) : null;
  graph.clearEdges();
  for (const [s, e, rel] of links) {
    if (!graph.hasNode(s) || !graph.hasNode(e) || graph.hasEdge(s, e) || graph.hasEdge(e, s)) continue;
    const bridge = rel === 'SAME_FIGURE_AS';
    graph.addDirectedEdge(s, e, { path: bridge ? 'curved' : 'straight', rel, size: 3.2, color: GOLD, zIndex: 3 });
  }
  document.body.classList.toggle('focused', !!nodes);
  renderer?.refresh();
}

function clearFocus() {
  setFocus(null);
  $('#card').classList.remove('open');
  showCypher(base);
}

function flyTo(keys: string[]) {
  if (!renderer || keys.length === 0) return;
  // While a name view hides the atlas, the camera stays put, so Back to the atlas returns to the view the reader left.
  if (getComputedStyle($('#atlas')).visibility === 'hidden') return;
  const pts = keys.filter((k) => graph.hasNode(k)).map((k) => renderer!.getNodeDisplayData(k)!);
  if (pts.length === 0) return;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const ratio = Math.min(1, Math.max(0.22, span * 1.8));
  // Keep the subject clear of the figure card: shift the camera right by half the card's width.
  const cam = renderer.getCamera();
  const open = $('#card').classList.contains('open');
  const w = $('#atlas').clientWidth;
  const shift = open
    ? (renderer.viewportToFramedGraph({ x: w / 2 + 200, y: 0 }).x
      - renderer.viewportToFramedGraph({ x: w / 2, y: 0 }).x) * (ratio / cam.ratio)
    : 0;
  cam.animate(
    { x: (Math.max(...xs) + Math.min(...xs)) / 2 + shift, y: (Math.max(...ys) + Math.min(...ys)) / 2,
      ratio },
    { duration: reduced ? 0 : 900, easing: 'cubicInOut' },
  );
}

// ---------- Figure card ----------
const chip = (f: Row) =>
  `<button class="chip" data-key="${esc(f.key)}" style="--c:${CONTINENT_COLOR[continentOf.get(String(f.home ?? '')) ?? ''] ?? GOLD}">${esc(f.name)}${f.note ? `<small>${esc(f.note)}</small>` : ''}</button>`;

// Two relatives with one name are told apart by their description, or by key when that matches too.
const notes = (rows: Row[]) => rows.map((r) => {
  const twins = rows.filter((o) => o.name === r.name);
  if (twins.length < 2) return '';
  const desc = String(r.description ?? '');
  return desc && twins.filter((o) => String(o.description ?? '') === desc).length === 1 ? desc : String(r.key);
});

const tag = (f: Row) =>
  `<span class="chip" style="--c:${CONTINENT_COLOR[continentOf.get(String(f.home ?? '')) ?? ''] ?? GOLD}">${esc(f.name)}</span>`;

async function showFigure(key: string): Promise<Shown | null> {
  const run = await engine.query(Q.FIGURE_CARD, { key });
  const f = run.rows[0];
  if (!f) return null;
  const home = pantheons.get(String(f.home));
  const fam = (title: string, rows: Row[]) => {
    const note = notes(rows);
    return rows.length ? `<h3>${title}</h3><div class="chips" data-rel="${title.toLowerCase()}">${rows.map((r, i) => chip({ ...r, home: graph.hasNode(String(r.key)) ? graph.getNodeAttribute(String(r.key), 'home') : '', note: note[i] })).join('')}</div>` : '';
  };
  const elsewhere = f.elsewhere as Row[];
  $('#card-body').innerHTML = `
    ${home?.art ? `<div class="card-art" style="background-image:url(${BASE}${home.art})"></div>` : ''}
    <p class="card-kicker" style="color:${CONTINENT_COLOR[home?.continent ?? ''] ?? GOLD}">${esc(home?.name ?? '')} ${esc(f.kind === 'figure' ? 'figure' : f.kind)}</p>
    <h2>${esc(f.name)}</h2>
    <p class="card-desc">${esc(f.description) || 'Wikidata gives no description.'}</p>
    ${elsewhere.length ? `<div class="elsewhere"><h3>The same figure elsewhere</h3><div class="chips">${elsewhere.map(chip).join('')}</div></div>` : ''}
    ${fam('Parents', f.parents as Row[])}
    ${fam('Consorts', f.consorts as Row[])}
    ${fam('Children', f.children as Row[])}
    ${(f.motifs as Row[]).length ? `<h3>Embodies</h3><div class="chips">${(f.motifs as Row[]).map((m) => `<button class="chip motif" data-motif="${esc(m.key)}">${esc(m.name)}</button>`).join('')}</div>` : ''}
    ${(f.stories as string[]).length ? `<h3>Told in</h3><p>${(f.stories as string[]).map(esc).join(', ')}</p>` : ''}
    <p class="card-source"><a href="https://www.wikidata.org/wiki/${esc(f.key)}" target="_blank" rel="noopener">${esc(f.key)} on Wikidata</a></p>`;
  $('#card').classList.add('open');
  const links: Link[] = [
    ...(f.parents as Row[]).map((p): Link => [String(p.key), key, 'PARENT_OF']),
    ...(f.children as Row[]).map((c): Link => [key, String(c.key), 'PARENT_OF']),
    ...(f.consorts as Row[]).map((c): Link => [key, String(c.key), 'SPOUSE_OF']),
    ...elsewhere.map((o): Link => [key, String(o.key), 'SAME_FIGURE_AS']),
  ];
  const near = [key, ...links.map(([s, e]) => (s === key ? e : s))];
  const named = [key, ...[elsewhere, f.parents as Row[], f.consorts as Row[]].flat().map((r) => String(r.key))];
  setFocus(near, links, named);
  flyTo(near);
  return { statements: [Q.FIGURE_CARD], params: { key }, runs: [run] };
}

// ---------- Search ----------
async function search(q: string): Promise<Row[]> {
  const words = q.trim().split(/\s+/).filter(Boolean).map((w) => `${w.replace(/[^\p{L}\p{N}]/gu, '')}*`);
  if (!words.length || words.every((w) => w === '*')) return [];
  return (await engine.query(Q.SEARCH, { q: words.join(' '), prefix: q.trim().toLowerCase() })).rows;
}

// A pick empties the list, which style.css then hides; a search still running when the pick lands never refills it.
function wireSearch(input: HTMLInputElement, list: HTMLElement, pick: (row: Row) => void) {
  let t = 0;
  let asked = 0;
  input.addEventListener('input', () => {
    window.clearTimeout(t);
    const ask = ++asked;
    t = window.setTimeout(async () => {
      const rows = await search(input.value);
      if (ask !== asked) return;
      list.innerHTML = rows.map((r) =>
        `<li><button data-key="${esc(r.key)}"><b>${esc(r.name)}</b><span>${esc(pantheons.get(String(r.home))?.name ?? '')} · ${esc(String(r.description ?? '').slice(0, 60))}</span></button></li>`).join('');
      list.querySelectorAll<HTMLButtonElement>('button').forEach((b, i) =>
        (b.onclick = () => { asked++; list.innerHTML = ''; pick(rows[i]); }));
    }, 140);
  });
}

// ---------- Views ----------
type Mode = 'atlas' | 'bridges' | 'motifs' | 'path';
type Change =
  | { mode: Mode } // a mode button
  | { pantheon: string } // a roundel click: that pantheon's family
  | { pick: () => Promise<Shown | null> | Shown | null } // a sidebar pick: a bridge, a motif, a family path
  | { card: string }; // a search pick, a canvas click, a family name or a chip: open that figure's card

// Each mode draws its sidebar and returns the Cypher behind it.
const modes: Record<Mode, () => Promise<Shown> | Shown> = {
  atlas: () => { $('#panel').innerHTML = ''; return atlasShown; },
  bridges: showBridges, motifs: showMotifs, path: showPath,
};

// The one view-switch path. Every mode button, sidebar pick, search pick and card open goes
// through here, so the canvas, the card and the Cypher panel always describe the same view.
async function switchView(change: Change) {
  if ('card' in change) {
    const shown = await showFigure(change.card);
    if (shown) showCypher(shown);
    return;
  }
  $('#card').classList.remove('open');
  if ('mode' in change || 'pantheon' in change) {
    const mode = 'mode' in change ? change.mode : null;
    document.querySelectorAll('.view').forEach((v) =>
      v.setAttribute('aria-pressed', String(v.getAttribute('data-view') === mode)));
    setFocus(null);
    document.body.classList.remove('family', 'bridges', 'motifs', 'path');
    base = 'mode' in change ? await modes[change.mode]() : await showPantheon(change.pantheon);
  } else {
    const shown = await change.pick();
    if (!shown) return;
    base = shown;
  }
  showCypher(base);
}

// The Bridges canvas draws only the figures the BRIDGES statement returns, each once, with one line per row.
async function showBridges(): Promise<Shown> {
  const run = await engine.query(Q.BRIDGES);
  const rows = run.rows as unknown as BridgeRow[];
  const layer = $('#bridge-view');
  layer.classList.remove('picked');
  layer.querySelectorAll('.being').forEach((el) => el.remove());
  const svg = $('#bridge-links');
  svg.innerHTML = '';
  const links = rows.map((r) => {
    const el = document.createElementNS(SVG, 'line');
    el.dataset.s = r.a;
    el.dataset.e = r.b;
    svg.appendChild(el);
    return el;
  });
  const names = layoutBridges(rows, (home) => pantheons.get(home)?.name ?? home);
  for (const n of names) {
    const b = document.createElement('button');
    b.className = 'being';
    b.dataset.key = n.key;
    b.style.setProperty('--glow', CONTINENT_COLOR[continentOf.get(n.home) ?? ''] ?? GOLD);
    b.innerHTML = `${esc(n.text)}<small>${esc(n.culture)}</small>`;
    b.onclick = () => void switchView({ card: n.key });
    layer.appendChild(b);
  }
  bridges = { layer, names, links };
  document.body.classList.add('bridges');
  placeNames(bridges, 'bridges');
  $('#panel').innerHTML = `<h2>Bridges</h2><p class="lede">Wikidata records these figures as the same being, told by two cultures. ${rows.length} of them, the best known first. Pick a pair to light it on the canvas, or a name there for its card.</p>
    <ol class="bridges">${rows.map((r, i) => `<li><button class="bridge" data-i="${i}" data-a="${esc(r.a)}" data-b="${esc(r.b)}" aria-pressed="false" aria-label="Show ${esc(r.aName)} and ${esc(r.bName)} on the canvas">${tag({ name: r.aName, home: r.aHome })}<span class="eq">is</span>${tag({ name: r.bName, home: r.bHome })}</button></li>`).join('')}</ol>`;
  $('#panel').querySelectorAll<HTMLButtonElement>('.bridges > li > button').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      void switchView({ pick: () => {
        $('#panel').querySelectorAll('.bridge').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
        focusBridge(b.dataset.a!, b.dataset.b!);
        return { statements: [Q.BRIDGES], runs: [run] };
      } });
    };
  });
  return { statements: [Q.BRIDGES], runs: [run] };
}

/** Light one bridge on the Bridges canvas, its two names and the line between them, and dim the rest. */
function focusBridge(a: string, b: string) {
  const layer = $('#bridge-view');
  layer.classList.add('picked');
  for (const el of layer.querySelectorAll<HTMLElement>('.being')) el.classList.toggle('on', el.dataset.key === a || el.dataset.key === b);
  for (const el of layer.querySelectorAll<SVGLineElement>('#bridge-links line')) {
    el.classList.toggle('on', el.dataset.s === a && el.dataset.e === b);
  }
}

// The Motifs canvas draws every motif sized by its weight; a pick redraws it with that motif's figures or
// tellings, each grouped with the others of its culture.
async function showMotifs(): Promise<Shown> {
  const run = await engine.query(Q.MOTIFS);
  const rows = run.rows;
  const most = Math.max(1, ...rows.map((m) => Number(m.weight)));
  drawTiles('', rows.map((m) => ({
    key: String(m.key), text: String(m.name), group: String(m.type),
    sub: m.type === 'story' ? `${m.weight} tellings` : `${m.weight} figures in ${m.cultures} cultures`,
    size: 0.8 + 0.8 * Math.sqrt(Number(m.weight) / most),
  })), (t) => {
    const b = document.createElement('button');
    b.dataset.motif = t.key;
    b.dataset.type = t.group;
    return b;
  });
  $('#panel').innerHTML = `<h2>Motifs</h2><p class="lede">Roles and stories that recur across the world. Pick one to see who carries it in every culture.</p>
    <div class="motifs">${rows.map((m) => `<button class="motif-btn" data-motif="${esc(m.key)}" data-type="${esc(m.type)}" aria-pressed="false"><b>${esc(m.name)}</b><span>${esc(m.weight)} ${m.type === 'story' ? 'tellings' : 'figures'}</span></button>`).join('')}</div>
    <div id="motif-result"></div>`;
  return { statements: [Q.MOTIFS], runs: [run] };
}

async function showMotif(key: string, type: string): Promise<Shown> {
  document.querySelectorAll('.motif-btn').forEach((m) => m.setAttribute('aria-pressed', String(m.getAttribute('data-motif') === key)));
  const out = $('#motif-result');
  const figureTile = (t: TileInput) => {
    const b = document.createElement('button');
    b.onclick = () => void switchView({ card: t.key });
    return b;
  };
  if (type === 'story') {
    const run = await engine.query(Q.STORY_MOTIF, { key });
    const rows = run.rows;
    drawTiles(key, rows.map((r) => ({
      key: String(r.story), text: String(r.name), sub: String(r.cultureName), group: String(r.culture), size: 1,
    })), () => document.createElement('div'));
    out.innerHTML = `<ol class="tellings">${rows.map((r) => `<li data-story="${esc(r.story)}" data-culture="${esc(r.culture)}"><b>${esc(r.cultureName)}</b> <span class="telling">${esc(r.name)}</span> ${(r.figures as Row[]).map((f) => chip({ ...f, home: r.culture })).join('')}</li>`).join('')}</ol>`;
    return { statements: [Q.STORY_MOTIF], params: { key }, runs: [run] };
  } else {
    const run = await engine.query(Q.ROLE_MOTIF, { key });
    const rows = run.rows;
    const byHome = new Map<string, Row[]>();
    for (const r of rows) byHome.set(String(r.home), [...(byHome.get(String(r.home)) ?? []), r]);
    drawTiles(key, rows.map((r) => ({
      key: String(r.key), text: String(r.name), sub: pantheons.get(String(r.home))?.name ?? String(r.home),
      group: String(r.home), size: 1,
    })), figureTile);
    out.innerHTML = `<ol class="tellings">${[...byHome].map(([h, fs]) => `<li data-culture="${esc(h)}"><b>${esc(pantheons.get(h)?.name ?? h)}</b> ${fs.slice(0, 6).map(chip).join('')}</li>`).join('')}</ol>`;
    return { statements: [Q.ROLE_MOTIF], params: { key }, runs: [run] };
  }
}

/** Redraw the Motifs canvas with these tiles, each an element from `make` holding its name over its second line. */
function drawTiles(motif: string, input: TileInput[], make: (t: TileInput) => HTMLElement) {
  const layer = $('#motif-view');
  layer.dataset.motif = motif;
  layer.querySelectorAll('.tile').forEach((el) => el.remove());
  const names = input.length ? layoutTiles(input) : [];
  for (const t of names) {
    const el = make(t);
    el.classList.add('tile');
    el.dataset.key = t.key;
    el.dataset.group = t.group;
    el.style.setProperty('--k', String(t.size));
    el.style.setProperty('--glow', CONTINENT_COLOR[continentOf.get(t.group) ?? ''] ?? GOLD);
    el.innerHTML = `<span class="tile-name">${esc(t.text)}</span><small>${esc(t.sub)}</small>`;
    layer.appendChild(el);
  }
  motifs = { layer, names, links: [] };
  document.body.classList.add('motifs');
  placeNames(motifs, 'motifs');
}

// ---------- Name views: a pantheon's family and the bridges ----------
/** Names laid out in layout units over an SVG of links, each line joining the names in its data-s and data-e. */
interface NameView { layer: HTMLElement; names: Named[]; links: SVGLineElement[] }
let family: NameView | null = null;
let bridges: NameView | null = null;
let motifs: NameView | null = null;
let chain: NameView | null = null;

async function showPantheon(key: string): Promise<Shown> {
  const params = { key };
  const run = await engine.query(Q.PANTHEON_FAMILY, params);
  const kin: Kin[] = run.rows.map((r) => ({
    key: String(r.key), name: String(r.name), fame: Number(r.fame ?? 0),
    children: (r.children as string[]).map(String), consorts: (r.consorts as string[]).map(String),
  }));
  const p = pantheons.get(key);
  const color = CONTINENT_COLOR[p?.continent ?? ''] ?? GOLD;
  const links = kinLinks(kin);
  const names = kin.length ? layoutFamily(kin) : [];
  const layer = $('#family');
  layer.style.setProperty('--glow', color);
  layer.querySelectorAll('.family-name').forEach((el) => el.remove());
  const svg = $('#family-links');
  svg.innerHTML = '';
  const lines = links.map((l) => {
    const el = document.createElementNS(SVG, 'line');
    el.dataset.s = l.s;
    el.dataset.e = l.e;
    el.classList.add(l.rel === 'PARENT_OF' ? 'parent' : 'consort');
    svg.appendChild(el);
    return el;
  });
  for (const n of names) {
    const b = document.createElement('button');
    b.className = 'family-name';
    b.dataset.key = n.key;
    b.textContent = n.text;
    b.onclick = () => void switchView({ card: n.key });
    layer.appendChild(b);
  }
  family = { layer, names, links: lines };
  document.body.classList.add('family');
  placeNames(family, 'family');
  $('#panel').innerHTML = `<button class="back" id="family-back">Back to the atlas</button>
    <h2>${esc(p?.name ?? key)}</h2>
    <p class="lede">${kin.length >= FAMILY_LIMIT
      ? `The ${kin.length} best known members of the pantheon, those with family in it first.`
      : `Every member of the pantheon, ${kin.length} in all.`} Solid lines join a parent to a child, dashed lines join consorts. Pick a name for its card.</p>`;
  $('#family-back').onclick = () => void switchView({ mode: 'atlas' });
  return { statements: [Q.PANTHEON_FAMILY], params, runs: [run] };
}

/** The stage width left of the open figure card, or the whole width when the card is shut or lies across the stage. */
function widthBesideCard(layer: HTMLElement): number {
  const card = $('#card');
  const width = layer.clientWidth;
  if (!card.classList.contains('open')) return width;
  // offsetLeft ignores the card's slide-in translate, so this is where the card comes to rest.
  const free = card.offsetLeft - layer.getBoundingClientRect().left;
  return free > width / 2 ? Math.min(width, free) : width;
}

/** Fit a name view to the stage with fitView while its body class is on, left of the figure card when it is open:
 *  names and links scaled together, no larger than FAMILY_MAX_SCALE allows. */
function placeNames(view: NameView | null, shown: string) {
  if (!view || !document.body.classList.contains(shown) || !view.names.length) return;
  const { layer } = view;
  const b = familyBounds(view.names);
  const width = widthBesideCard(layer);
  const { s, ox, oy } = fitView(b, width, layer.clientHeight, 40);
  layer.style.setProperty('--name', `${(NAME_EM * s).toFixed(2)}px`);
  const at = new Map(view.names.map((n) => [n.key, n]));
  for (const el of layer.querySelectorAll<HTMLElement>(':scope > [data-key]')) {
    const n = at.get(el.dataset.key!)!;
    el.style.left = `${ox + s * n.label.x0}px`;
    el.style.top = `${oy + s * n.label.y0}px`;
    el.style.width = `${s * (n.label.x1 - n.label.x0)}px`;
    el.style.height = `${s * (n.label.y1 - n.label.y0)}px`;
  }
  for (const el of view.links) {
    const a = at.get(el.dataset.s!)!;
    const z = at.get(el.dataset.e!)!;
    el.setAttribute('x1', (ox + s * a.x).toFixed(1));
    el.setAttribute('y1', (oy + s * a.y).toFixed(1));
    el.setAttribute('x2', (ox + s * z.x).toFixed(1));
    el.setAttribute('y2', (oy + s * z.y).toFixed(1));
  }
}

// The Family path canvas starts with a prompt; once both figures are picked it draws only the path's figures as a
// labeled chain, or says that no family path joins them.
function showPath(): Shown {
  $('#panel').innerHTML = `<h2>Family path</h2><p class="lede">Pick two figures. Relate finds the shortest chain of parents, consorts and shared identities between them.</p>
    <label>From<input id="path-from" type="search" placeholder="Zeus" autocomplete="off"></label><ul class="results" id="path-from-list"></ul>
    <label>To<input id="path-to" type="search" placeholder="Odin" autocomplete="off"></label><ul class="results" id="path-to-list"></ul>
    <div id="path-result"></div>`;
  document.body.classList.add('path');
  drawChain(null, 'Pick a figure to start from and one to end at, and the family path between them is drawn here.');
  const picked: { from?: Row; to?: Row } = {};
  const go = async (): Promise<Shown | null> => {
    if (!picked.from || !picked.to) return null;
    const params = { from: picked.from.key, to: picked.to.key };
    const run = await engine.query(Q.FAMILY_PATH, params);
    const shown = { statements: [Q.FAMILY_PATH], params, runs: [run] };
    const res = run.rows[0];
    const out = $('#path-result');
    if (!res) {
      const none = `No family path joins ${picked.from.name} and ${picked.to.name}.`;
      out.innerHTML = `<p class="lede" id="path-none">${esc(none)}</p>`;
      drawChain(null, none);
      return shown;
    }
    const figs = res.figures as Row[];
    const links = res.links as string[];
    drawChain(figs, '', links);
    out.innerHTML = `<ol class="path">${figs.map((f, i) => `<li>${chip(f)}${i < links.length ? `<span class="eq">${esc(LINK_WORDS[links[i]])}</span>` : ''}</li>`).join('')}</ol>`;
    return shown;
  };
  wireSearch($('#path-from'), $('#path-from-list'), (r) => { picked.from = r; $<HTMLInputElement>('#path-from').value = String(r.name); void switchView({ pick: go }); });
  wireSearch($('#path-to'), $('#path-to-list'), (r) => { picked.to = r; $<HTMLInputElement>('#path-to').value = String(r.name); void switchView({ pick: go }); });
  return { statements: [Q.FAMILY_PATH], runs: [] };
}

/** Redraw the Family path canvas: the figures as a chain with each link's type halfway along it, or only `note`. */
function drawChain(figs: Row[] | null, note: string, rels: string[] = []) {
  const layer = $('#path-view');
  layer.querySelectorAll(':scope > [data-key]').forEach((el) => el.remove());
  const svg = $('#path-links');
  svg.innerHTML = '';
  $('#path-note').textContent = note;
  chain = null;
  if (!figs) return;
  const drawn = layoutChain(figs.map((f) => ({ key: String(f.key), name: String(f.name) })), rels,
    layer.clientWidth, layer.clientHeight, 40);
  const glow = (key: string) => CONTINENT_COLOR[continentOf.get(String(figs.find((f) => f.key === key)?.home ?? '')) ?? ''] ?? GOLD;
  const lines = drawn.links.map((l) => {
    const el = document.createElementNS(SVG, 'line');
    el.dataset.s = l.s;
    el.dataset.e = l.e;
    svg.appendChild(el);
    return el;
  });
  for (const n of drawn.names) {
    const b = document.createElement('button');
    b.className = 'chain-name';
    b.dataset.key = n.key;
    b.style.setProperty('--glow', glow(n.key));
    b.textContent = n.text;
    b.onclick = () => void switchView({ card: n.key });
    layer.appendChild(b);
  }
  for (const l of drawn.links) {
    const el = document.createElement('span');
    el.className = 'chain-link';
    el.dataset.key = l.label.key;
    el.dataset.rel = l.rel;
    el.textContent = l.label.text;
    layer.appendChild(el);
  }
  chain = { layer, names: [...drawn.names, ...drawn.links.map((l) => l.label)], links: lines };
  placeNames(chain, 'path');
}

function wireUi() {
  wireSearch($('#search'), $('#search-list'), (r) => void switchView({ card: String(r.key) }));
  document.querySelectorAll<HTMLButtonElement>('.view').forEach((b) => {
    b.onclick = () => void switchView({ mode: b.dataset.view as Mode });
  });
  document.querySelectorAll<HTMLButtonElement>('.continent').forEach((b) => {
    b.style.setProperty('--c', CONTINENT_COLOR[b.dataset.continent!]);
    b.onclick = () => {
      const k = b.dataset.continent!;
      if (state.hidden.has(k)) state.hidden.delete(k); else state.hidden.add(k);
      b.setAttribute('aria-pressed', String(!state.hidden.has(k)));
      renderer?.refresh();
    };
  });
  document.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-key].chip, [data-motif]');
    if (!t) return;
    if (t.dataset.motif) {
      const key = t.dataset.motif;
      const type = t.dataset.type ?? 'role';
      if (t.classList.contains('motif-btn') || t.closest('#motif-view')) {
        void switchView({ pick: () => showMotif(key, type) });
      } else {
        void switchView({ mode: 'motifs' }).then(() => switchView({ pick: () => showMotif(key, type) }));
      }
    } else if (t.dataset.key && !t.closest('.bridges')) {
      void switchView({ card: t.dataset.key });
    }
  });
  $('#card-close').onclick = () => clearFocus();
  const placeAll = () => {
    placeNames(family, 'family');
    placeNames(bridges, 'bridges');
    placeNames(motifs, 'motifs');
    placeNames(chain, 'path');
  };
  window.addEventListener('resize', placeAll);
  // Opening or closing the card refits the name views, so no name sits under it.
  new MutationObserver(placeAll).observe($('#card'), { attributes: true, attributeFilter: ['class'] });
  $('#cypher-toggle').onclick = () => $('#cypher').classList.toggle('open');
  // On a phone the cartouche is a bottom sheet; the toggle opens and closes it over the atlas.
  const sheetToggle = $<HTMLButtonElement>('#cartouche-toggle');
  sheetToggle.onclick = () => {
    const open = $('#cartouche').classList.toggle('open');
    sheetToggle.setAttribute('aria-expanded', String(open));
    sheetToggle.textContent = open ? 'Show the atlas' : 'Search and views';
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearFocus(); });
}

function report(message: string) {
  const el = $('#toast');
  el.textContent = `Relate could not answer: ${message}`;
  el.classList.add('show');
  window.setTimeout(() => el.classList.remove('show'), 8000);
}
window.addEventListener('unhandledrejection', (e) => {
  report(e.reason instanceof Error ? e.reason.message : String(e.reason));
  console.error(e.reason);
});

wireUi();
void boot();
