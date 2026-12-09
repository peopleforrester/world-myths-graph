<!-- ABOUTME: Architecture for World Myths in a Graph: a visual explorer of mythology that runs Relate in the browser. -->
<!-- ABOUTME: Covers the data pipeline, the shared graph in a local Neo4j, the per-pantheon agents and the in-page Relate engine. -->

# Architecture: World Myths in a Graph

Status: approved by Michael, 2026-12-09, for issue #2.
Due with the Devpost entry on Thursday 2026-12-10, 9:00 pm ET.

## The idea

Open a web page and the whole of world mythology is on screen as a graph,
ready to pan, zoom and click. Every pantheon is a cluster of gods, heroes and
creatures. Bright bridges run between clusters wherever two cultures tell of
the same figure (Zeus and Jupiter) or the same story (the great flood). Click a
god and see their family; pick two gods and see the path between them; pick
a motif and watch it light up on a world map.

No server answers any of it. The page runs Relate's WebAssembly build in a
worker and queries a graph stored in the browser itself, so the demo link a
judge opens is the database.

## Verified facts behind the design

Every item was read on 2026-12-09 from the live source unless marked.

| Fact | Source |
|---|---|
| Relate 1.6.0 is current: npm `@relate/relate-wasm` 1.6.0 (Apache-2.0), PyPI `relate-db` 1.6.0, GitHub release v1.6.0 published 2026-12-08 | npm registry, PyPI JSON API, GitHub releases API |
| The browser build opens a durable store as `RelateDb.open("opfs://<name>")` only in a dedicated module worker; one handle per store per site; in-memory stores need no worker | relatedb.ai `guides/embed/browser.md`, verified against 1.6.0 |
| The browser build has transactions (`db.begin()`, `commit()`, `rollback()`), vector indexes with `SEARCH`, and full-text indexes | relatedb.ai `reference/api/wasm.md`, 1.6.0 |
| The browser build has no `LOAD CSV`; rows arrive as JSON parameters, and statement text is capped | same page |
| Results return nodes, relationships and paths as JSON (`{"id","kind","labels","properties"}`; a path is an ordered array), which a renderer can draw directly | same page, "Value shapes" |
| Only Chrome 157 has been checked for the browser build; no other browser is claimed | browser guide |
| `relate pull` copies what a Cypher query returns from Neo4j or Aura over the HTTP Query API v2, into an empty or new store only | relatedb.ai `reference/cli/pull.md`, 1.6.0 |
| `relate push` merges a store's subgraph into Neo4j or Aura on keys from the store's constraints, never deletes, creates no remote constraint, and has `--dry-run` | relatedb.ai `reference/cli/push.md`, 1.6.0 |
| The push page says no live Neo4j was available when it was verified; its live behavior is described from the spec, not a run | same page |
| Pull and push are CLI commands, with no call in the Python or Node clients | talks-knowledge `talks/2026-12-08_relate-showcase-repos.md` (Relate 1.2.0 lab); not re-checked at 1.6.0 |
| The hackathon accepts a working demo link in place of a video, and the entry must disclose Relate capabilities, third-party tools and AI tools | same talks-knowledge note, from the rules note read 2026-12-08 |

## Three planes

```mermaid
flowchart LR
  subgraph Build["Build plane (Python, offline)"]
    WD[(Wikidata<br/>query service)] --> L[loader]
    L --> SEED[(seed store<br/>Relate, local)]
  end
  subgraph Shared["Shared plane"]
    AURA[(Neo4j<br/>local container)]
  end
  subgraph Agents["Agent plane (one task per pantheon)"]
    T1[Norse task<br/>fresh store] 
    T2[Greek task<br/>fresh store]
    T3[... task<br/>fresh store]
  end
  subgraph Visual["Visual plane (browser, no server)"]
    SNAP[myths snapshot<br/>JSON, static file] --> W[worker:<br/>Relate WASM<br/>opfs://myths-v1]
    W --> UI[explorer UI:<br/>graph canvas, map,<br/>Cypher panel]
  end
  SEED -- "relate push" --> AURA
  AURA -- "relate pull" --> T1 & T2 & T3
  T1 & T2 & T3 -- "relate push --dry-run, then push" --> AURA
  AURA -- "export" --> SNAP
```

1. **Build plane.** A Python loader reads Wikidata into a local Relate store
   and pushes it to Neo4j.
2. **Agent plane.** One task per pantheon pulls its slice from Neo4j into a
   fresh store, finds cross-culture links and motifs locally, and pushes only
   its new links. This is the documented Relate pattern the write-up already
   describes.
3. **Visual plane.** The enriched graph is exported once as a static
   snapshot. The page loads it into Relate in the browser and renders every
   view from Cypher run in the page.

The visual plane is the product a judge sees. The other two produce its
data, and they show Relate's pull and push working with Neo4j.

## Graph model

Kept from the drafted write-up, with three additions the visuals need
(marked new).

```
(:Figure {qid, name, kind, description, embedding})   kind: god | hero | creature
(:Pantheon {qid, name})
(:Culture {qid, name, location})                      location: point, WGS-84 (new)
(:Story {qid, name, description, embedding})
(:Motif {key, name})                                  key: flood, trickster, ... (new label key)

(:Figure)-[:MEMBER_OF]->(:Pantheon)-[:OF_CULTURE]->(:Culture)
(:Figure)-[:PARENT_OF]->(:Figure)
(:Figure)-[:SPOUSE_OF]->(:Figure)
(:Figure)-[:APPEARS_IN]->(:Story)-[:HAS_MOTIF]->(:Motif)
(:Figure)-[:SAME_FIGURE_AS {source}]->(:Figure)       source: wikidata | agent (new property)
```

- **Keys.** Uniqueness constraints on `Figure.qid`, `Pantheon.qid`,
  `Culture.qid`, `Story.qid` and `Motif.key`, created on Neo4j before the
  first push, because push creates none.
- **`SAME_FIGURE_AS.source`** separates links Wikidata states from links an
  agent proposed, so the UI can draw them differently and nobody mistakes a
  proposal for a sourced fact.
- **`Culture.location`** is what puts the flood myth on a map. It comes from
  Wikidata coordinates where they exist; a culture without coordinates stays
  off the map rather than being placed by guess.
- **Wikidata ids and properties are not assumed.** The loader's first task
  is to find the classes for deity, hero and legendary creature, and the
  properties for parent, spouse, pantheon membership, culture, "said to be
  the same as" and coordinates, with the query service. Each is recorded in
  `pipeline/wikidata.yaml` with the query that confirmed it.
- **Size budget.** At most 20,000 nodes and 60,000 relationships, well under
  AuraDB Free's 200,000 and 400,000, and small enough to load in a browser
  in seconds. The loader stops loudly if a query returns more.

## Build plane: the loader

`pipeline/load.py`, Python 3.14 with uv, `relate-db` pinned to 1.6.0.

1. Run each SPARQL query against the Wikidata query service, with a
   progress bar per query and a descriptive User-Agent (the service asks for
   one; it names the project, not a person).
2. Cache each raw response under `data/raw/` with the query and the date, so
   a rerun does not hit Wikidata and the build is reproducible offline.
3. Map rows to nodes and relationships with pure functions (the unit tests
   cover these), and write them into a local seed store with `UNWIND`
   batches.
4. Create the constraints on Neo4j, then `relate push` the seed store.

Short descriptions are Wikidata's own CC0 text. Nothing else is copied: no
Wikipedia prose, no images.

## Agent plane: one task per pantheon

`pipeline/agents.py` runs every pantheon in turn (or in parallel, one
process per store, since each store has one writer).

1. **Pull.** `relate pull` into `stores/<pantheon>/`, a new directory, with
   a query for the pantheon's figures plus every figure one hop outside it.
2. **Work locally**, with no network:
   - **Same figure elsewhere.** Propose `SAME_FIGURE_AS {source: 'agent'}`
     between figures of different pantheons whose descriptions are close in
     vector space and that share a role or a family position. Wikidata's
     own links are kept as `source: 'wikidata'`.
   - **Motifs.** Tag stories with motifs by vector similarity to a short
     motif definition. The flood motif comes first because it gives the map
     its best view.
3. **Push.** `relate push --dry-run` with `--types SAME_FIGURE_AS,HAS_MOTIF`,
   print the plan, then the same push for real. Each task writes only its own
   pantheon's links, so pushes never overlap.

**Embeddings** are computed once in the build plane, in Python, with a small
open sentence-embedding model chosen and pinned at build time (to be checked
for license and current version before use). They are stored as a vector
property, so both the agents and the browser can run `SEARCH` on them
without a model of their own.

## Visual plane: the explorer

A static site in `web/`, built with Vite and TypeScript, served from GitHub
Pages, for Chrome. Library versions are pinned at build time from the registries, not
from this document.

### Engine in a worker

- `web/src/engine.worker.ts` loads `@relate/relate-wasm` 1.6.0 from the
  package's own files served unchanged, as the browser guide prescribes.
- On first visit it opens `opfs://myths-v1`, fetches
  `data/myths-snapshot.json`, and loads it in one transaction with `UNWIND`
  batches sized under the statement cap, then creates the indexes (vector on
  `Figure.embedding` and `Story.embedding`, full-text on names). A progress
  bar shows percent loaded.
- On later visits the store is already in OPFS, so the page opens it and is
  ready at once. A new snapshot gets a new store name (`myths-v2`), which
  is the cache bust.
- The page sends Cypher and parameters to the worker and gets the JSON
  envelope back. One message protocol, one handle, as the guide requires.

### The views

Each view is one or two Cypher statements, and the **Cypher panel** shows
the exact statement behind whatever is on screen, so the demo teaches the
query as it shows the result.

| View | What it shows | Relate feature on display |
|---|---|---|
| **Constellation** (home) | Every pantheon as a colored cluster; `SAME_FIGURE_AS` edges as bridges between clusters, solid for Wikidata, dashed for agent proposals | Whole-graph read, rendered with WebGL |
| **Figure card** | Click a node: family, pantheon, stories, and "who is this elsewhere" | One-hop pattern match |
| **Family path** | Pick two figures; the shortest family path between them, drawn as a chain | `SHORTEST` path selector over `PARENT_OF` and `SPOUSE_OF` |
| **Motif map** | Pick a motif; cultures that tell it light up on a world map, linked by the stories | Point properties, motif traversal |
| **Kindred spirits** | "More like this" for any figure, across all pantheons | Vector index and `SEARCH`, in the browser |
| **Search box** | Type a name in any language Wikidata gives | Full-text index |

### Rendering

- **Graph canvas:** sigma.js on graphology, which draws with WebGL and stays
  smooth at tens of thousands of nodes. Layout (ForceAtlas2) is computed once
  in the build and shipped as `x, y` on each node, so the page opens on a
  finished layout with no settling animation.
- **Map:** d3-geo with Natural Earth 1:110m country outlines, which are in
  the public domain. No map tiles, so no tile service, key or license terms.
- **Look:** as the art direction above sets out.

## Repository layout

```
pipeline/            Python: Wikidata loader, embeddings, agents, snapshot export
  wikidata.yaml      the confirmed Wikidata classes and properties, each with its query
tests/               pytest: row mapping, snapshot shape, agent link rules
web/                 Vite + TypeScript explorer
  src/engine.worker.ts
  src/views/         one module per view
  tests/             vitest for envelope-to-graph mapping
  e2e/               Playwright in Chrome: loads the page, runs each view
data/
  raw/               cached Wikidata responses (CC0)
  myths-snapshot.json
docs/architecture.md
```

## Testing

| Level | What | Tool |
|---|---|---|
| Unit | Wikidata rows to graph, motif and same-figure rules, snapshot shape | pytest |
| Unit | Relate envelope to graphology nodes and edges | vitest |
| Integration | Pull, local work and push against a Neo4j container on 127.0.0.1, labeled as a test container | pytest |
| End to end | The built site in Chrome: engine loads, snapshot lands in OPFS, each view returns rows and draws | Playwright |

For issue #1, `AGENTS.md` declares `Test command:` as ruff, pytest (unit)
and vitest, and `E2E command:` as the integration tests plus Playwright.

## Build order and cut line

Due Thursday 2026-12-10, 9:00 pm ET, on a moving day, so the work is ordered
so that each step leaves a submittable entry.

1. **Loader to snapshot**, Wikidata straight to `myths-snapshot.json`.
2. **Explorer on the snapshot**: engine worker, Constellation, Figure card,
   Family path, Search. Deploy to Pages. *This is the minimum entry.*
3. **Embeddings**, then Kindred spirits and the agent-proposed links.
4. **Motif map.**
5. **Neo4j round trip**: seed push, per-pantheon pull and push, snapshot
   exported from Neo4j. The integration test runs against a Neo4j container
   either way.
6. Write-up blanks filled, demo recording, submission.

If time runs short, cut from the bottom of 3 to 5, never step 2.

## Decisions, 2026-12-09

Michael's answers to the three open questions, plus a fourth direction:

1. **The write-up changes.** The explorer is the demo; the elevator pitch
   and "What it does" in the talks-knowledge write-up are reworded to match,
   by issue on talks-knowledge.
2. **Local only.** The shared graph is a Neo4j container on 127.0.0.1, not
   Aura. Everything this document says about Aura applies to that container:
   the loader pushes to it, the agents pull from and push to it.
3. **Chrome only.** The page targets Chrome, the one browser Relate's
   WebAssembly build is verified in, and says so.
4. **As beautiful and artistic as possible**, then, the same day, large,
   flamboyant and bright, in the spirit of Hades. The art direction below
   governs every view.

## Art direction: the gods in full color

Michael's direction, 2026-12-09, replacing the engraved star atlas: large,
flamboyant and showy as well as functional, with bright painted artwork in
the spirit of the Hades video game, covering every pantheon and its
stories, with at least one pantheon on every inhabited continent and
several regions per continent where Wikidata allows. Antarctica has no
human mythology and is the one continent left out.

**Artwork.** Original, generated for this project with Gemini image
generation (disclosed in the entry): a title splash and one painted
roundel per pantheon, 34 images in all, from `art/prompts.yaml`. The Greek
roundel is made first and conditions every later image, so the set shares
one hand: thick ink outlines, vivid painterly color, gold leaf, glowing rim
light, and a border drawn from each culture's own ornament. Prompts
describe the style and never name the game; nothing is copied from it.
Ten pantheons are living religions; their roundels show landscape, emblem
and pattern, never a sacred being drawn as a game character.

**Palette.** A deep aubergine ground, one blazing color per continent, and
gold leaf for whatever joins two cultures.

| Name | Hex | Role |
|---|---|---|
| Underworld | `#1B0B24` | page and canvas ground |
| Bone | `#FFF3E0` | text and figure names |
| Gold leaf | `#FFC94A` | cross-culture bridges, focus, the shared accent |
| Lapis | `#4F7CFF` | Europe |
| Molten | `#FF7A1F` | Africa |
| Magenta | `#FF3D8B` | Asia |
| Jade | `#3FE0A0` | North America |
| Amethyst | `#B56CFF` | South America |
| Electric teal | `#1FD6E8` | Oceania |

**Type.** Grenze Gotisch for titles, pantheon and figure names: a
blackletter crossed with a Roman, sharp and theatrical. Alegreya Sans for
controls and text. Both self-hosted from Fontsource (SIL OFL).

**Layout.** The whole window is a map of the gods. Each pantheon's roundel
sits at its homeland's place on an Equal Earth projection, pushed apart
just enough not to overlap, with its figures as glowing stars over the
painting. Gold bridges arc between pantheons wherever Wikidata says two
figures are the same. A cartouche on the left holds search, the views and
a continent filter; a figure's card opens on the right under its
pantheon's painting.

```
+------------------------------------------------------------------+
|[cartouche]      (Norse)            (Slavic)                       |
| search        (Celtic)  (Greek)--gold--(Hittite)   (Korean)       |
| Atlas          (Roman)~~~~gold~~~~(Egyptian)  (Hindu) (Japanese)  |
| Family path  (Aztec)(Maya)        (Yoruba)                 [card]|
| Motifs        (Lakota)      (Inca)        (Aboriginal) (Maori)   |
| [Cypher]                                                          |
+------------------------------------------------------------------+
```

**Principles.**

- The map of painted roundels is the showpiece; the controls around it
  stay quiet and few.
- Color means continent; gold means a link between cultures. Nothing else
  is colored for decoration.
- One orchestrated moment: the splash, then the camera falls into the map
  as the roundels light up continent by continent and the gold bridges
  draw. After that, motion only answers a click. `prefers-reduced-motion`
  skips it.
- Keyboard focus is visible, text meets WCAG AA on the ground, and the
  continent colors stay distinct for color-blind viewers alongside their
  names.

## Verified facts behind the design

Every item was read on 2026-12-09 from the live source unless marked.

| Fact | Source |
|---|---|
| Relate 1.6.0 is current: npm `@relate/relate-wasm` 1.6.0 (Apache-2.0), PyPI `relate-db` 1.6.0, GitHub release v1.6.0 published 2026-12-08 | npm registry, PyPI JSON API, GitHub releases API |
| The browser build opens a durable store as `RelateDb.open("opfs://<name>")` only in a dedicated module worker; one handle per store per site; in-memory stores need no worker | relatedb.ai `guides/embed/browser.md`, verified against 1.6.0 |
| The browser build has transactions (`db.begin()`, `commit()`, `rollback()`), vector indexes with `SEARCH`, and full-text indexes | relatedb.ai `reference/api/wasm.md`, 1.6.0 |
| The browser build has no `LOAD CSV`; rows arrive as JSON parameters, and statement text is capped | same page |
| Results return nodes, relationships and paths as JSON (`{"id","kind","labels","properties"}`; a path is an ordered array), which a renderer can draw directly | same page, "Value shapes" |
| Only Chrome 157 has been checked for the browser build; no other browser is claimed | browser guide |
| `relate pull` copies what a Cypher query returns from Neo4j or Aura over the HTTP Query API v2, into an empty or new store only | relatedb.ai `reference/cli/pull.md`, 1.6.0 |
| `relate push` merges a store's subgraph into Neo4j or Aura on keys from the store's constraints, never deletes, creates no remote constraint, and has `--dry-run` | relatedb.ai `reference/cli/push.md`, 1.6.0 |
| The push page says no live Neo4j was available when it was verified; its live behavior is described from the spec, not a run | same page |
| Pull and push are CLI commands, with no call in the Python or Node clients | talks-knowledge `talks/2026-12-08_relate-showcase-repos.md` (Relate 1.2.0 lab); not re-checked at 1.6.0 |
| The hackathon accepts a working demo link in place of a video, and the entry must disclose Relate capabilities, third-party tools and AI tools | same talks-knowledge note, from the rules note read 2026-12-08 |

## Three planes

```mermaid
flowchart LR
  subgraph Build["Build plane (Python, offline)"]
    WD[(Wikidata<br/>query service)] --> L[loader]
    L --> SEED[(seed store<br/>Relate, local)]
  end
  subgraph Shared["Shared plane"]
    AURA[(Neo4j<br/>local container)]
  end
  subgraph Agents["Agent plane (one task per pantheon)"]
    T1[Norse task<br/>fresh store] 
    T2[Greek task<br/>fresh store]
    T3[... task<br/>fresh store]
  end
  subgraph Visual["Visual plane (browser, no server)"]
    SNAP[myths snapshot<br/>JSON, static file] --> W[worker:<br/>Relate WASM<br/>opfs://myths-v1]
    W --> UI[explorer UI:<br/>graph canvas, map,<br/>Cypher panel]
  end
  SEED -- "relate push" --> AURA
  AURA -- "relate pull" --> T1 & T2 & T3
  T1 & T2 & T3 -- "relate push --dry-run, then push" --> AURA
  AURA -- "export" --> SNAP
```

1. **Build plane.** A Python loader reads Wikidata into a local Relate store
   and pushes it to Neo4j.
2. **Agent plane.** One task per pantheon pulls its slice from Neo4j into a
   fresh store, finds cross-culture links and motifs locally, and pushes only
   its new links. This is the documented Relate pattern the write-up already
   describes.
3. **Visual plane.** The enriched graph is exported once as a static
   snapshot. The page loads it into Relate in the browser and renders every
   view from Cypher run in the page.

The visual plane is the product a judge sees. The other two produce its
data, and they show Relate's pull and push working with Neo4j.

## Graph model

Kept from the drafted write-up, with three additions the visuals need
(marked new).

```
(:Figure {qid, name, kind, description, embedding})   kind: god | hero | creature
(:Pantheon {qid, name})
(:Culture {qid, name, location})                      location: point, WGS-84 (new)
(:Story {qid, name, description, embedding})
(:Motif {key, name})                                  key: flood, trickster, ... (new label key)

(:Figure)-[:MEMBER_OF]->(:Pantheon)-[:OF_CULTURE]->(:Culture)
(:Figure)-[:PARENT_OF]->(:Figure)
(:Figure)-[:SPOUSE_OF]->(:Figure)
(:Figure)-[:APPEARS_IN]->(:Story)-[:HAS_MOTIF]->(:Motif)
(:Figure)-[:SAME_FIGURE_AS {source}]->(:Figure)       source: wikidata | agent (new property)
```

- **Keys.** Uniqueness constraints on `Figure.qid`, `Pantheon.qid`,
  `Culture.qid`, `Story.qid` and `Motif.key`, created on Neo4j before the
  first push, because push creates none.
- **`SAME_FIGURE_AS.source`** separates links Wikidata states from links an
  agent proposed, so the UI can draw them differently and nobody mistakes a
  proposal for a sourced fact.
- **`Culture.location`** is what puts the flood myth on a map. It comes from
  Wikidata coordinates where they exist; a culture without coordinates stays
  off the map rather than being placed by guess.
- **Wikidata ids and properties are not assumed.** The loader's first task
  is to find the classes for deity, hero and legendary creature, and the
  properties for parent, spouse, pantheon membership, culture, "said to be
  the same as" and coordinates, with the query service. Each is recorded in
  `pipeline/wikidata.yaml` with the query that confirmed it.
- **Size budget.** At most 20,000 nodes and 60,000 relationships, well under
  AuraDB Free's 200,000 and 400,000, and small enough to load in a browser
  in seconds. The loader stops loudly if a query returns more.

## Build plane: the loader

`pipeline/load.py`, Python 3.14 with uv, `relate-db` pinned to 1.6.0.

1. Run each SPARQL query against the Wikidata query service, with a
   progress bar per query and a descriptive User-Agent (the service asks for
   one; it names the project, not a person).
2. Cache each raw response under `data/raw/` with the query and the date, so
   a rerun does not hit Wikidata and the build is reproducible offline.
3. Map rows to nodes and relationships with pure functions (the unit tests
   cover these), and write them into a local seed store with `UNWIND`
   batches.
4. Create the constraints on Neo4j, then `relate push` the seed store.

Short descriptions are Wikidata's own CC0 text. Nothing else is copied: no
Wikipedia prose, no images.

## Agent plane: one task per pantheon

`pipeline/agents.py` runs every pantheon in turn (or in parallel, one
process per store, since each store has one writer).

1. **Pull.** `relate pull` into `stores/<pantheon>/`, a new directory, with
   a query for the pantheon's figures plus every figure one hop outside it.
2. **Work locally**, with no network:
   - **Same figure elsewhere.** Propose `SAME_FIGURE_AS {source: 'agent'}`
     between figures of different pantheons whose descriptions are close in
     vector space and that share a role or a family position. Wikidata's
     own links are kept as `source: 'wikidata'`.
   - **Motifs.** Tag stories with motifs by vector similarity to a short
     motif definition. The flood motif comes first because it gives the map
     its best view.
3. **Push.** `relate push --dry-run` with `--types SAME_FIGURE_AS,HAS_MOTIF`,
   print the plan, then the same push for real. Each task writes only its own
   pantheon's links, so pushes never overlap.

**Embeddings** are computed once in the build plane, in Python, with a small
open sentence-embedding model chosen and pinned at build time (to be checked
for license and current version before use). They are stored as a vector
property, so both the agents and the browser can run `SEARCH` on them
without a model of their own.

## Visual plane: the explorer

A static site in `web/`, built with Vite and TypeScript, served from GitHub
Pages, for Chrome. Library versions are pinned at build time from the registries, not
from this document.

### Engine in a worker

- `web/src/engine.worker.ts` loads `@relate/relate-wasm` 1.6.0 from the
  package's own files served unchanged, as the browser guide prescribes.
- On first visit it opens `opfs://myths-v1`, fetches
  `data/myths-snapshot.json`, and loads it in one transaction with `UNWIND`
  batches sized under the statement cap, then creates the indexes (vector on
  `Figure.embedding` and `Story.embedding`, full-text on names). A progress
  bar shows percent loaded.
- On later visits the store is already in OPFS, so the page opens it and is
  ready at once. A new snapshot gets a new store name (`myths-v2`), which
  is the cache bust.
- The page sends Cypher and parameters to the worker and gets the JSON
  envelope back. One message protocol, one handle, as the guide requires.

### The views

Each view is one or two Cypher statements, and the **Cypher panel** shows
the exact statement behind whatever is on screen, so the demo teaches the
query as it shows the result.

| View | What it shows | Relate feature on display |
|---|---|---|
| **Constellation** (home) | Every pantheon as a colored cluster; `SAME_FIGURE_AS` edges as bridges between clusters, solid for Wikidata, dashed for agent proposals | Whole-graph read, rendered with WebGL |
| **Figure card** | Click a node: family, pantheon, stories, and "who is this elsewhere" | One-hop pattern match |
| **Family path** | Pick two figures; the shortest family path between them, drawn as a chain | `SHORTEST` path selector over `PARENT_OF` and `SPOUSE_OF` |
| **Motif map** | Pick a motif; cultures that tell it light up on a world map, linked by the stories | Point properties, motif traversal |
| **Kindred spirits** | "More like this" for any figure, across all pantheons | Vector index and `SEARCH`, in the browser |
| **Search box** | Type a name in any language Wikidata gives | Full-text index |

### Rendering

- **Graph canvas:** sigma.js on graphology, which draws with WebGL and stays
  smooth at tens of thousands of nodes. Layout (ForceAtlas2) is computed once
  in the build and shipped as `x, y` on each node, so the page opens on a
  finished layout with no settling animation.
- **Map:** d3-geo with Natural Earth 1:110m country outlines, which are in
  the public domain. No map tiles, so no tile service, key or license terms.
- **Look:** as the art direction above sets out.

## Repository layout

```
pipeline/            Python: Wikidata loader, embeddings, agents, snapshot export
  wikidata.yaml      the confirmed Wikidata classes and properties, each with its query
tests/               pytest: row mapping, snapshot shape, agent link rules
web/                 Vite + TypeScript explorer
  src/engine.worker.ts
  src/views/         one module per view
  tests/             vitest for envelope-to-graph mapping
  e2e/               Playwright in Chrome: loads the page, runs each view
data/
  raw/               cached Wikidata responses (CC0)
  myths-snapshot.json
docs/architecture.md
```

## Testing

| Level | What | Tool |
|---|---|---|
| Unit | Wikidata rows to graph, motif and same-figure rules, snapshot shape | pytest |
| Unit | Relate envelope to graphology nodes and edges | vitest |
| Integration | Pull, local work and push against a Neo4j container on 127.0.0.1, labeled as a test container | pytest |
| End to end | The built site in Chrome: engine loads, snapshot lands in OPFS, each view returns rows and draws | Playwright |

For issue #1, `AGENTS.md` declares `Test command:` as ruff, pytest (unit)
and vitest, and `E2E command:` as the integration tests plus Playwright.

## Build order and cut line

Due Thursday 2026-12-10, 9:00 pm ET, on a moving day, so the work is ordered
so that each step leaves a submittable entry.

1. **Loader to snapshot**, Wikidata straight to `myths-snapshot.json`.
2. **Explorer on the snapshot**: engine worker, Constellation, Figure card,
   Family path, Search. Deploy to Pages. *This is the minimum entry.*
3. **Embeddings**, then Kindred spirits and the agent-proposed links.
4. **Motif map.**
5. **Neo4j round trip**: seed push, per-pantheon pull and push, snapshot
   exported from Neo4j. The integration test runs against a Neo4j container
   either way.
6. Write-up blanks filled, demo recording, submission.

If time runs short, cut from the bottom of 3 to 5, never step 2.

## Decisions, 2026-12-09

Michael's answers to the three open questions, plus a fourth direction:

1. **The write-up changes.** The explorer is the demo; the elevator pitch
   and "What it does" in the talks-knowledge write-up are reworded to match,
   by issue on talks-knowledge.
2. **Local only.** The shared graph is a Neo4j container on 127.0.0.1, not
   Aura. Everything this document says about Aura applies to that container:
   the loader pushes to it, the agents pull from and push to it.
3. **Chrome only.** The page targets Chrome, the one browser Relate's
   WebAssembly build is verified in, and says so.
4. **As beautiful and artistic as possible**, then, the same day, large,
   flamboyant and bright, in the spirit of Hades. The art direction below
   governs every view.

## Art direction: a celestial atlas

Early star atlases already drew myths as graphs. Bayer's *Uranometria*
(1603) and Hevelius's *Firmamentum* (1690) engraved Perseus, Andromeda and
the rest over the stars that make them. The explorer takes that literally:
each pantheon is an engraved constellation, each figure a star, and the
bridges between cultures are drawn like the great circles of a chart.

**Palette.** Historical pigments on a ground of deep Prussian blue, the
color of a hand-colored chart rather than a black night.

| Name | Hex | Role |
|---|---|---|
| Prussian ground | `#13294B` | page and canvas ground |
| Engraver's line | `#C9D3E3` | graticule, outlines, quiet text |
| Lead white | `#F2ECDD` | stars, headings, body text |
| Orpiment | `#E6B54A` | cross-culture bridges, the one bright accent |
| Vermilion, verdigris, azurite, rose madder, umber | `#D9573F`, `#4FA38A`, `#8DB4E2`, `#C8789C`, `#A57B55` | culture families, one each, never decoration |

**Type.** IM Fell Double Pica, Igino Marini's digitization of the Fell
types cut in the 1670s and 1680s, the same era as the atlases, for titles,
pantheon names and figure names. Alegreya Sans for controls and running
text, a humanist sans with calligraphic roots that sits beside the Fell
without imitating it. Both self-hosted from Fontsource (SIL Open Font
License), so the page makes no font request to a third party.

**Layout.** The chart fills the window. Controls sit in one narrow
cartouche on the left; a figure's card unfolds from the right like a
plate's legend. Text is left aligned; nothing is centered except the title
cartouche.

```
+--------------------------------------------------------------+
| [cartouche: title,    ]                                       |
| [ search, views       ]      engraved graticule rings         |
|                              * *  Norse          [legend card]|
|                           *  *   *   . . orpiment bridge . .  |
|                          Greek  * *        * * Germanic       |
| [Cypher, the query    ]                                       |
| [ behind the view     ]                                       |
+--------------------------------------------------------------+
```

**Principles.**

- The chart is the one bold thing. Everything around it is quiet: thin
  engraved rules, no cards, no shadows, no gradients.
- Color encodes culture and bridges only. Orpiment means "the same figure
  or story in another culture" everywhere it appears.
- One orchestrated moment: on first load the constellations ignite
  pantheon by pantheon, then the orpiment bridges draw. After that, motion
  only answers a click. `prefers-reduced-motion` skips the ignition.
- Figure names are set in the Fell, at the size an engraver would letter a
  star name, and appear as the camera comes close.
- The motif map is a mappa in the same hand: Natural Earth coastlines in
  engraver's line on the Prussian ground, an Equal Earth projection, the
  cultures that tell the motif marked in their culture's pigment.
- Keyboard focus is visible, contrast meets WCAG AA for all text, and the
  culture pigments are checked for color-blind separation.
