<!-- ABOUTME: Decisions taken in world-myths-graph, append-only, oldest first, each with its reason. -->
<!-- ABOUTME: Read before changing the stack, the data model, the art direction or the test commands. -->

# Decisions

## 2026-12-09T16:13:58Z · 1.3 · Architecture approved

Michael approved `docs/architecture.md` (sha256:3046c8752278) on 2026-12-09 with
four answers: the explorer replaces the terminal run as the demo, so the
write-up is reworded; the shared graph is a local Neo4j container, not
Aura; the page targets Chrome only, the one browser Relate's WASM build is
verified in; and the explorer should be as beautiful and artistic as
possible, which the art direction (a celestial atlas) answers.

## 2026-12-09T16:13:58Z · 1.2 · Rejected approaches

### REJECTED: A dark night sky with gold stars as the visual direction
**Why:** It is the generic default for any "constellation" graph and says
nothing about mythology. The celestial-atlas direction comes from the
subject: star atlases engraved myths over the stars.
**Status:** Permanent for this entry.
**Do not suggest:** near-black grounds with one neon or gold accent, glow
effects as decoration.

### REJECTED: AuraDB as the shared graph
**Why:** Michael chose local only (2026-12-09), and Relate's push docs have
no run against a live remote, which a deadline build should not be first to
test.
**Status:** Revisit when the entry is submitted and Aura is wanted for a talk.
**Do not suggest:** Aura Free as a fallback for the e2e test.

## 2026-12-09T22:30:00Z · 1.2 · Amendment: art direction changed to painted pantheons

Michael asked mid-build for the page to be "large flamboyant and showy as well
as functional", with bright art in the spirit of the Hades video game covering
every pantheon, at least one per continent. The celestial-atlas section of
`docs/architecture.md` was replaced by "the gods in full color": original
generated roundel art per pantheon, an aubergine ground with one blazing color
per continent, Grenze Gotisch with Alegreya Sans. Living traditions are drawn
as emblems and landscapes, not as game characters. The approved sha above
covers the plan before this change; the rest of the plan stands.

## 2026-12-09T22:30:00Z · 2.2 · Rejected approaches

### REJECTED: Pinning sigma 3 to keep @sigma/edge-curve
**Why:** sigma 4.0.6 (2026-11-10) is current and has curved edge paths built
in (`pathCurved` from `sigma/rendering`); the plugin only targets sigma 3.
**Status:** Permanent.
**Do not suggest:** downgrading sigma or adding @sigma/edge-curve back.

### REJECTED: SPARQL (WDQS) for the loader
**Why:** WDQS answered 429 "Aggressively rate-limiting to 1 req / min" during
an outage on 2026-12-09; the MediaWiki search API with `haswbstatement` returns
the same members (checked: Greek 328 direct, Norse 508 by P1080).
**Status:** Revisit when WDQS is out of its outage mode.
**Do not suggest:** per-class SPARQL queries with retries.

## 2026-12-28 · 1.3 · The architecture Doc is replaced whole from the repo copy (#3)

The Google Doc in `docs/drive-links.md` was made from `docs/architecture.md`
at `3cf8303` on 2026-12-09. The repo copy has since gained the approval
answers, the painted-pantheons art direction, the "As built, 2026-12-10"
section, and lost a duplicated half (`afb59fc`). The Doc's body is replaced
from the file at `afb59fc`, which is also `staging`'s copy, with
`gog docs write --replace --markdown --check-orphans`, the command
talks-knowledge used for its AI Council Doc (talks-knowledge#313). It refuses the write
when an open comment would lose its quoted text. Any edit made in the
Doc since 2026-12-09 stays in the Doc's version history. This host has no
`gog` login, so the write goes to a higher tier on netcup, and a later run reads
the Doc back before `docs/drive-links.md` records the match.

## 2026-12-30 · 2.2 · The atlas is a continent board of pantheon nodes (#20)

The atlas drew every figure as a dot in a sunflower inside its roundel, on an
Equal Earth map whose collision pushes left Zulu mid-ocean and buried labels in
Europe (#5, defects 1, 2, 3, 6 and 10). It now draws one roundel per pantheon on
a board that says it is not a map: the Americas, then Europe over Africa, then
Asia over Oceania, each culture starting in its rough place within its continent.
Collision keeps circles and labels apart. Springs pull pantheons that share
figures together, so Greek and Roman sit side by side and their edge (92 shared
figures) is the widest and crosses no other roundel. A real projection was
rejected because fourteen cultures crowd Europe and the Near East; any
projection that keeps their labels apart turns back into the near-map #5 faults.

- One SVG line per pantheon pair, from the `ATLAS_PAIRS` statement, drawn under
  the roundels with its width growing with the square root of the shared count.
  The figure-level `ATLAS_LINKS` statement is gone; a selection draws its own links.
- Figures stay in the sigma graph but are drawn only for a selection.
- Roundel labels are Alegreya Sans Bold sized in graph units, so they scale with
  the camera and the layout can keep them apart. Grenze Gotisch stays for titles.
- `d3-geo` and `@types/d3-geo` were removed: the layout no longer projects.

## 2026-12-30 · 3.3 · The Test command installs the web packages before pytest (#26)

`tests/test_page_cypher.py` runs `web/scripts/build-snapshot.ts`, which
imports `d3-geo` from `web/node_modules`. Commit `939e20d` added that test
and a Test command that ran `uv run pytest -q` before `npm ci`, so on a
fresh clone both of its tests errored with `ERR_MODULE_NOT_FOUND`. CI never
showed it: its Python job deselects the file, and its web job runs it after
`npm ci`. The Test command now starts with `(cd web && npm ci)`.
`tests/test_agents_md.py` fails if a later edit puts `pytest` ahead of
`npm ci` again. Commit `be1d992` later removed `d3-geo` with the map
projection, so the snapshot build imports no package today and the tests
pass with no `web/node_modules`. The page-Cypher fixture does not require
`web/node_modules` for that reason. When a node step fails, the test
failure quotes node's stderr (`ERR_MODULE_NOT_FOUND` and the package name)
in place of a bare exit status. Its skip when `node` is absent is now a
failure as well.

## 2026-12-30 · 2.2 · A roundel click opens its pantheon's family (#21)

Clicking a pantheon roundel in the atlas draws that pantheon's family in place of
the atlas: one name per figure, with lines for PARENT_OF and SPOUSE_OF between
them, and a button back to the atlas. Clicking a name opens the figure's card.
The `PANTHEON_FAMILY` statement picks the figures by MEMBER_OF, so the Greek
view holds members of the Greek pantheon only (742 in the full graph,
where 1,890 figures are homed Greek).

- The view draws at most `FAMILY_LIMIT` (60) names: members with family inside
  the pantheon first, then the best known. Sixty keeps every
  pantheon at 12 px or more on a 1440x900 window; the layout test checks it for
  all 33.
- Names are HTML buttons over an SVG of links in their own layer. Sigma culls
  and draws labels on the canvas, so neither a click on a name nor its font and
  box could be checked from the page.
- The layout runs in the browser from the statement's rows. It is a force
  layout with box collision: a child settles below its parents, and it throws
  an error on any overlap of two names.
- The roundels stay under the sigma canvas, so a roundel click is found on
  sigma's `clickStage` by hit-testing the roundel's circle and label.

## 2026-12-30 · 2.2 · Bridges draws its own canvas of the bridged figures (#22)

Bridges mode left the atlas on screen until a pair was picked, then drew the
pair as figure dots over the roundels (#5, defect 4). Switching to Bridges now
hides the atlas and its roundels and draws only the figures in the `BRIDGES`
rows, with one gold line per row. Picking a pair in the list lights its two
names and its line and dims the rest; it no longer moves the atlas camera.

- A figure in several bridges is drawn once: Zeus is in ten of the sixty rows,
  so one box per row end would repeat him ten times.
- Each name carries its culture on a second line, so a pair reads as one being
  in two cultures. Names of one culture are pulled together and kept further
  from other cultures' names than from their own, so Greek and Roman read as
  two groups side by side.
- `layoutBridges` in `web/src/layout.ts` is a pure force layout with box
  collision, like the family layout, and throws on any overlap. The page fits it
  with the family view's fitting code (`placeNames`), so both views keep names at
  12 px or more on a 1440x900 window.

## 2026-12-31 · 2.2 · The name views fit beside the open figure card (#29)

With a card open, the family, Bridges, Motifs and Family path canvases fit their
names to the part of the stage left of the card, and refit when the card opens
or closes. The card sits over the stage, so a fit to the whole stage put the
rightmost names under it (Selene and Nemesis in the Greek family at 1440x900).

- The drawing moves left and shrinks only as far as it must: one fitting rule
  covers both, since a drawing bound by height only moves.
- On a phone the card lies across the top of the stage, so no width is reserved.
- Names may fall under 12 px while the card is open, since the stage left of it
  is about 600 px wide at 1440x900.

## 2026-12-31 · 2.2 · The Greek family stays at 12 px beside the open card (#31)

The #29 entry put the stage left of the card at about 600 px wide at 1440x900.
In Chrome it is 692 px: the card is 380 px wide, border included, and sits
18 px from the right edge. Fitted to that width, the Greek family draws its names
at 12.2 px with Zeus's card open, so no layout or card change was needed for it.
The pantheon test now asserts every Greek name is 12 px or larger and clear of
the card while it is open.

- The names clear 12 px by 0.2 px. The layout and snapshot are deterministic,
  so the test catches any drift that pushes the Greek names under 12 px.
- Larger families still shrink under 12 px beside the card on the same window:
  Norse to about 9.1 px, Chinese to 9.4 px, Aztec to 9.8 px, Roman to 11.0 px.
  That needs a taller layout for the narrower stage or a narrower card, and is
  left to its own issue.

## 2026-12-31 · 2.2 · Every family stays at 12 px beside the open card (#32)

The family layout now comes out about as tall as it is wide. Its starting spiral
is round, and the pull toward the center is twice as strong across as down; it
was the other way round, which drew wide families. Every pantheon on
data/graph.json now fits the 692 px stage left of an open card at 13.3 px or
more on a 1440x900 window (Aztec is the smallest), and the closed view keeps
every family at 12 px or more.

- One shape serves both stages, so the names keep their places when a card
  opens and the drawing only moves and shrinks. A second layout for the narrower
  stage would rearrange every name under the reader's pointer as the card opens.
- The card keeps its 380 px width; a narrower card alone could not bring Norse
  from 9.1 px to 12 px.
- With the card shut, the wide stage now leaves space at the sides of the
  drawing, and some large families draw a little smaller than before. The
  smallest is Chinese at 15.0 px, down from 15.5 px.
- fitView in layout.ts holds the page's fit, so the unit test checks every
  pantheon's names land left of the card with the same arithmetic the page uses.
  The end-to-end test opens a card in every pantheon's family in Chrome.

## 2026-12-31 · E2E specs read their expectations from the snapshot under test (#30)

CI builds the snapshot from `tests/fixtures/graph.json` before Playwright runs,
and the E2E command in AGENTS.md runs on the committed full snapshot. The
pantheon and Bridges specs hard-coded counts and Wikidata keys from the full
graph (more than 20 Greek names, 60 bridges, Thor at Q42952), so they failed in
CI on the fixture's 20 figures.

- Every spec reads `public/data/myths-snapshot.json` for its counts and keys, as
  the atlas spec does: the family draws as many names as there are Greek
  members up to `FAMILY_LIMIT`, Bridges lists as many rows as there are cross
  `SAME_FIGURE_AS` links up to 60, and Zeus and Jupiter are found by name.
- The family spec checks the drawn lines against the snapshot's `PARENT_OF`
  and `SPOUSE_OF` links among the drawn names, which holds on any graph.
- A test that reads `innerText` from the figure card first waits for the card
  to be visible. The card starts its slide in hidden, and `innerText` of hidden
  text is empty, so the namesake test failed whenever two workers slowed it.

## 2026-12-31 · Motifs and Family path specs hold on the test fixture (#34)

The web job stayed red after #30: the Motifs spec still expected more than 30
roundels, and the Family path spec used full-graph keys and figures the fixture
lacked (Thor at Q42952, a Zeus to Thor link, Aten).

- The Motifs spec reads its roundel count from the snapshot under test, and the
  Family path spec finds each figure's key by name there, failing at load when a
  name is missing or shared.
- The fixture gains Aten (Egyptian, with no family links) and Wikidata's Zeus
  `SAME_FIGURE_AS` Thor link, so Zeus to Odin and Zeus to Aten read the same on
  both graphs. No multi-step path through a same-figure link agreed on both
  graphs without a fixture change.
- The figure card's `elsewhere` list has no order, so the page-Cypher test checks
  that Jupiter appears anywhere in Zeus's list.

## 2026-12-31 · Playwright failures show as public annotations on GitHub Actions (#35)

The web job stayed red after #34, failing in `npx playwright test`, while every
spec passed on the fixture snapshot in local Chrome, with 2 workers and with
WebGL forced onto SwiftShader as on a runner with no GPU. The job log needs a
signed-in account, and the check-run annotations held only "Process completed
with exit code 1", so the failing test could not be named.

- On GitHub Actions, Playwright adds its `github` reporter to `list`. Each failing
  test becomes an annotation with its spec, line and error, and the public
  check-run API serves annotations without sign-in.
- Elsewhere the reporter stays `list`, so local runs print as before.

## 2027-01-01 · 2.2 · The relate pull and push round trip (#4)

`pipeline/seed.py` loads `data/graph.json` into Neo4j: a fresh local seed store with a
uniqueness constraint on `key` per label, the same constraints created on Neo4j (push makes
none), then `relate push`. `pipeline/agents.py` runs one task per pantheon: `relate pull`, the
local work in `pipeline/work.py`, `relate push --dry-run`, `relate push`.

- **A task's slice is its figures by `home`.** Every figure with a home belongs to exactly one
  task, where `MEMBER_OF` puts some in several pantheons and leaves most family members in none.
  The pull adds every node one hop from those figures, the same-figure links among each figure's
  partners, and the seven stories with their ends.
- **Cross-culture links come from Wikidata's links alone.** Two figures of different homes that
  Wikidata calls the same figure as one of the task's figures are proposed as the same figure
  (`rule: 'shared-identity'`, `via` the bridging figure). Proposals are never used as evidence,
  so no proposal builds on another. Start and end follow key order, as the loader writes
  Wikidata's pairs, so Neo4j's directed `MERGE` meets the same relationship from either side.
- **Tasks run in turn, not in parallel.** A pair can be bridged in two pantheons. Run in turn,
  the second task pulls the first one's link among its figure's partners and does not propose it
  again, so no two pushes write the same relationship.
- **Flood tags are `(:Figure)-[:MOTIF_TAG]->(:Motif)`.** All seven stories already carry
  `HAS_MOTIF` from their Wikidata class, and the explorer's schema keeps `HAS_MOTIF` for
  stories, so a figure's tag has its own type. A figure is tagged when it appears in a flood
  story (`rule: 'story'`) or when the vector search finds its description near "flood deluge"
  (`rule: 'description'`, cosine 0.25 or more).
- **The vectors are TF-IDF over the store's own descriptions.** No model, no download, no
  network. Hashed bags of words were tried first and rejected: on one-word descriptions a hash
  collision scored "Buddhist deity" and "Son of Hermes" as flood figures (cosine 0.30 and 0.21).
  A sentence-embedding model was not tried; it would add a model download to the setup and a
  large dependency to tag a handful of figures. The query uses only the motif's own words,
  since "ship" and "waters" found a ship and sea gods.
- **Push is scoped to the task's run.** `--query` returns the relationships with this task's
  `by` and this run's `run`, and `--nodes-update skip` leaves the figures in Neo4j untouched, so
  the local `embedding` vectors never leave the store. Each task counts its links and tags in
  Neo4j after the push and stops the run on a shortfall.
- **Versions.** The installer in the README always installs the latest relate CLI; CI pins
  1.7.0, downloaded from the GitHub release and checked against its SHA-256 from the release's
  signed `SHA256SUMS`. `relate-db` stays at 1.6.0 to match the WebAssembly build the
  explorer's tests run; a store the 1.7.0 CLI wrote opened in `relate-db` 1.6.0. The container
  is `neo4j:2026.11.0-community` (Docker Hub, 2026-12-28), publishing HTTP (relate's Query API)
  and Bolt (Neo4j Browser) on 127.0.0.1 only, with a fixed password for that loopback container in `compose.yaml` and
  `pipeline/remote.py`.
- **Where it was checked.** The build host had Podman with no machine and no Docker, so no
  Neo4j container could run there. Pull, work and push were run end to end against
  `relate serve`, which serves the same HTTP Query API, and the e2e test's body passed there.
  The e2e test against a Neo4j container runs in CI (`roundtrip` job) and in the E2E command.
- **The loader reads Wikidata through the MediaWiki API**, as the 2026-12-09 entry records,
  where the request names the query service.

## 2027-01-01 · Terminal recording of the round trip (#39)

- **Recorded against the `compose.yaml` container under Podman.** This host has no Docker, so
  a Podman 6.2.1 machine (libkrun, 2 CPUs, 3 GB) ran the container, started from
  `compose.yaml` with podman-compose 1.6.0 (run through `uvx`, not a project dependency) and
  left to report healthy before `uv run python -m pipeline.seed`. The machine's files lived in
  the clone's ignored `tmp/` and were removed after the recording.
- **asciinema 3.2.1, headless, 110x32.** `asciinema rec --headless --window-size 110x32
  --command "uv run python -m pipeline.agents" docs/roundtrip.cast` writes asciicast v3. The
  run took 24.7 s for 33 tasks and pushed 527 cross-culture links and 5 flood tags. The relate
  CLI was 1.7.0, the version CI pins.
- **No video file committed.** An agg 1.9.0 GIF came to 8.7 MB and an H.264 MP4 to 4.2 MB for 28
  seconds of text. Devpost takes a video as a YouTube, Vimeo or Youku link, so a file in the
  repo would not reach the entry; `agg docs/roundtrip.cast roundtrip.gif` makes one on demand.
- **The cast shows the recording host's absolute store paths** in relate's `pulled ... to`
  lines, since `pipeline.agents` passes relate an absolute `--database` path.
