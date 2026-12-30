# world-myths-graph

Test command: `uv run ruff check . && (cd web && npm ci) && uv run pytest -q && cd web && npx tsc --noEmit && npx vitest run`
E2E command: `cd web && npm ci && npx playwright install chromium && npx playwright test`
