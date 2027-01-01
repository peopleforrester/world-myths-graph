# world-myths-graph

Test command: `(cd web && npm ci) && uv run ruff check . && uv run pytest -q && cd web && npx tsc --noEmit && npx vitest run`
E2E command: `uv run pytest -m e2e -q && cd web && npm ci && npx playwright install chromium && npx playwright test`
