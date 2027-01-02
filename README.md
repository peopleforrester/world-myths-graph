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

## The round trip: relate pull, local work, relate push

A Neo4j container holds the shared graph. One task per pantheon copies its slice into a fresh local Relate store with `relate pull`, works there with no network, prints its `relate push --dry-run` plan, and pushes its new links and tags back with `relate push`. This is Relate's documented pattern for agents beside a shared graph.

Setup, in two commands (needs [uv](https://docs.astral.sh/uv/) and Docker):

```
curl -sSfL https://relatedb.ai/install.sh | bash && uv sync
docker compose up -d --wait && uv run python -m pipeline.seed
```

The first installs the relate CLI into `~/.local/bin` and the Python packages. The second starts Neo4j 2026.11 Community on `127.0.0.1:7474`, writes `data/graph.json` into a local seed store, creates a uniqueness constraint on `key` for every label in Neo4j (the Wikidata id for figures and stories), and pushes the seed store, printing a dry-run plan before the push.

Then the one command:

```
uv run python -m pipeline.agents
```

[docs/roundtrip.cast](docs/roundtrip.cast) is a terminal recording of that command against the `compose.yaml` container, from the first pull to the three answers in 25 seconds. Play it with `asciinema play docs/roundtrip.cast`.

Each of the 33 tasks, one after another:

1. **`relate pull`** of its pantheon, every figure whose `home` it is, every node one hop from those figures, and the flood stories, into a new store under `stores/<pantheon>/`. The pull copies Neo4j's key constraints with the data.
2. **Local work**, in the embedded store with no network (`pipeline/work.py`):
   - **Cross-culture links.** When Wikidata says two figures of different pantheons are each the same figure as one of this pantheon's figures, the task proposes a link between them, `SAME_FIGURE_AS {source: 'agent', rule: 'shared-identity', via}`. Only Wikidata's own links count as evidence, so no proposal builds on another.
   - **The flood motif.** A figure of this pantheon that appears in a flood story gets a `MOTIF_TAG {source: 'agent', rule: 'story'}` to the flood motif.
   - **The vector search.** The task gives each of its figures a TF-IDF vector of its Wikidata description, builds a vector index, and runs a Cypher `SEARCH` for the flood motif's words. A close match gets a `MOTIF_TAG {rule: 'description', score}`.
3. **`relate push --dry-run`** of exactly the links and tags this task made in this run, printed as the plan.
4. **`relate push`** of the same, merged on the key constraints. Figures already in Neo4j are left as they are (`--nodes-update skip`), and nothing is deleted. The task then counts what landed in Neo4j and stops the run on any shortfall.

Every pushed relationship carries `source: 'agent'`, the pantheon that made it (`by`) and the run's time (`run`), so a proposal never passes for a fact Wikidata states. Tasks run in turn, so each pulls what earlier tasks pushed and none proposes a link twice. Running the command again proposes nothing new. To start over from the Wikidata graph alone, run `docker compose down` and the setup's second command again.

### The three questions

Open Neo4j Browser at http://localhost:7474 (user `neo4j`, password `world-myths-local`) and run these. When it finishes, the command prints the same answers.

**Who is Zeus across cultures?** Wikidata's links and the links the tasks proposed, with the figure each proposal went through.

```cypher
MATCH (zeus:Figure {key: 'Q34201'})-[r:SAME_FIGURE_AS]-(other:Figure)
RETURN other.name AS figure, other.home AS pantheon, r.source AS source, r.via AS via
ORDER BY source DESC, pantheon, figure
```

**Which pantheons tell a flood story?** Pantheons whose culture tells a flood story, and the figures the tasks tagged with the flood motif.

```cypher
MATCH (flood:Motif {key: 'flood'}), (p:Pantheon)
OPTIONAL MATCH (p)-[:OF_CULTURE]->(:Culture)<-[:TOLD_IN]-(s:Story)-[:HAS_MOTIF]->(flood)
OPTIONAL MATCH (f:Figure {home: p.key})-[:MOTIF_TAG]->(flood)
WITH p, collect(DISTINCT s.name) AS stories, collect(DISTINCT f.name) AS tagged
WHERE size(stories) > 0 OR size(tagged) > 0
RETURN p.name AS pantheon, stories, tagged
ORDER BY pantheon
```

**What is the shortest family path from Zeus to Odin?** Over parent, spouse and same-figure links, with the pantheon that proposed each agent link.

```cypher
MATCH p = SHORTEST 1
  (a:Figure {key: 'Q34201'})-[:PARENT_OF|SPOUSE_OF|SAME_FIGURE_AS]-+(b:Figure {key: 'Q43610'})
RETURN [n IN nodes(p) | n.name + ' (' + coalesce(n.home, '?') + ')'] AS figures,
       [r IN relationships(p) | type(r) + coalesce(' by ' + r.by, '')] AS links
```

The e2e test (`uv run pytest -m e2e`) seeds a throwaway Neo4j container, runs the command, asks Neo4j these three questions and runs the Greek task again to check it proposes nothing new. CI runs it on each push to staging and main.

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

- `pipeline/load.py` collects pantheon members by Wikidata class, mythology (P1080) and description, then family links (P22, P25, P40, P26), cross-culture identities (P460), homelands (P625) and flood stories. `docs/architecture.md` has the graph model.
- `pipeline/seed.py` loads that graph into Neo4j, `pipeline/agents.py` runs the pantheon tasks, and `pipeline/questions.py` holds the three questions.
- `web/` is a Vite and TypeScript page. `src/engine.worker.ts` runs Relate; `src/queries.ts` holds every Cypher statement the page runs.
- `art/` holds the prompts for the roundel paintings. The art is original and AI-generated for this project; living traditions appear as emblems and landscapes, never as characters.

## Run it locally

```
uv sync && uv run python -m pipeline.load      # about an hour; Wikidata rate-limits
cd web && npm ci && npm run snapshot && npm run dev
```

Tests: `uv run pytest -q` (the model, the Wikidata client, the seed store, each task's local work, and every page statement run on Relate), `uv run pytest -m e2e` (the round trip against a Neo4j container, with Docker or Podman and the relate CLI) and `cd web && npx playwright test` (the page end to end in Chrome).

## Relate capabilities used

- The WebAssembly build (`@relate/relate-wasm` 1.6.0) in a web worker, over the browser's OPFS, answering every explorer view with Cypher, `SHORTEST` included.
- The Python package (`relate-db` 1.6.0) for the seed store and each task's local work, with uniqueness constraints, a vector index and the Cypher `SEARCH` clause.
- The CLI's `relate pull` and `relate push` (checked with relate 1.7.0) over Neo4j's HTTP Query API: pull into a fresh store with the source's constraints, then push with a dry-run plan, merge keys from the constraints and a `--query` scope.

## Third-party tools

Neo4j 2026.11 Community in Docker for the shared graph; uv, httpx, PyYAML and tqdm in the pipeline; pytest and ruff for its tests; Vite, TypeScript, sigma.js 4 and graphology for the explorer, with vitest and Playwright for its tests; the fonts Grenze Gotisch and Alegreya Sans from Fontsource.

## AI tools

The 34 roundel and splash paintings are original images made with Gemini 3 Pro Image from `art/prompts.yaml`. The code was written with an AI coding assistant.

## Data and license

Facts and short descriptions come from [Wikidata](https://www.wikidata.org/), released under CC0; thanks to its editors. The repository copies no other text or art. Code is under the Apache License 2.0 (`LICENSE`).

Built for the Relate hackathon, December 2026.
