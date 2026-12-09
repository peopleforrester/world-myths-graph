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
