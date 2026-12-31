# world-myths-graph

Gods, heroes and monsters of 33 pantheons on six continents, with every being two cultures share drawn as a bridge between them. The whole graph runs in your browser tab: [Relate by Neo4j](https://github.com/relatedb/relate), an embedded graph database compiled to WebAssembly, answers every view with Cypher.

**Open the explorer:** https://peopleforrester.github.io/world-myths-graph/ (Chrome)

![The atlas of pantheons](docs/images/2-atlas.png)

## Views

- **Atlas.** Every pantheon is a painted roundel, grouped by continent from the Americas in the west to Asia and Oceania in the east. One gold edge joins each pair of pantheons with figures in common, its width growing with their count of shared figures.
- **Figure cards.** Search any name. The card shows parents, children, consorts, the roles a figure embodies, and the same figure in other cultures.
- **Bridges.** Figures Wikidata records as one being told by two cultures, drawn on a canvas of their own: each figure once, under its culture's name and near the rest of its culture, with a gold line to the same being in each other culture. Pick a pair in the list to light it.
- **Motifs.** Roles that recur everywhere (sun, war, death, creation) and the great flood, told from Mesopotamia to the Andes.
- **Family path.** The shortest chain of parents, spouses and shared identities between any two figures.
- **The Cypher behind it.** Open the Cypher panel to see the exact statement Relate ran for the current view and how long it took in your tab.

The first visit loads the graph into Relate over the browser's private file system (OPFS); later visits open it in place.

## How it is built

```
Wikidata (CC0) ──► pipeline/ (Python, relate-db) ──► data/graph.json
                                                        │
                    web/scripts/build-snapshot.ts ◄─────┘  layout: continent board + collision
                                │
                    web/public/data/myths-snapshot.json
                                │
  browser: worker ── Relate WASM over OPFS ── Cypher ──► sigma.js atlas + painted roundels
```

- `pipeline/` collects pantheon members by Wikidata class, mythology (P1080) and description, then family links (P22, P25, P40, P26), cross-culture identities (P460), homelands (P625) and flood stories. `docs/architecture.md` has the graph model.
- `web/` is a Vite and TypeScript page. `src/engine.worker.ts` runs Relate; `src/queries.ts` holds every Cypher statement the page runs.
- `art/` holds the prompts for the roundel paintings. The art is original and AI-generated for this project; living traditions appear as emblems and landscapes, never as characters.

## Run it locally

```
uv sync && uv run python -m pipeline.load      # about an hour; Wikidata rate-limits
cd web && npm ci && npm run snapshot && npm run dev
```

Tests: `uv run pytest -q` (the model, the Wikidata client, and every page statement run on Relate) and `cd web && npx playwright test` (the page end to end in Chrome).

## Data and license

Facts come from [Wikidata](https://www.wikidata.org/), released under CC0. Code is Apache 2.0.

Built for the Relate hackathon, December 2026.
