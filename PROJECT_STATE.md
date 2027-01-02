Phase: 3.3 Promote
Approved: 2026-12-09T16:13:58Z by Michael (sha256:3046c8752278)

<!-- ABOUTME: Where world-myths-graph stands: phase, plan and what comes next. -->
<!-- ABOUTME: Rewritten on each phase transition; decisions.md holds the history. -->

# World Myths in a Graph: project state

Relate hackathon showcase entry, due Thursday 2026-12-10, 9:00 pm ET.

## Current Plan

The plan is `docs/architecture.md` (issue #2), approved with Michael's
answers recorded in its Decisions section.

- [x] Approve the architecture
- [x] Loader to snapshot: 5,406 nodes and 9,217 relationships from Wikidata (5,314 figures, 33 pantheons)
- [x] Explorer built: splash, atlas of painted roundels, figure card, bridges, motifs, family path, Cypher panel; e2e green in Chrome on the fixture graph
- [x] Roundel art for all 33 pantheons plus the splash (art/generate.py)
- [x] Deployed 2026-12-10 to https://peopleforrester.github.io/world-myths-graph/ (main 5097250); gallery screenshots in docs/images
- [ ] Embeddings and Kindred spirits
- [ ] Motif map
- [x] Round trip built (#4): `pipeline.seed` loads the graph into Neo4j, `pipeline.agents` runs 33 pantheon tasks (relate pull, local work with a vector search, dry-run push, relate push), README holds the three questions
- [ ] Round trip run against a Neo4j container: the e2e test runs in CI's `roundtrip` job; the build host has no container runtime, so it was checked end to end against `relate serve` only
- [x] Terminal recording of the round trip (#39): `docs/roundtrip.cast`, 25 s against the compose.yaml container under Podman, linked from the README
- [x] Test commands in AGENTS.md (issue #1)
- [ ] Write-up blanks filled in talks-knowledge, by issue
