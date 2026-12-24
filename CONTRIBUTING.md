# Contributing to Surn

Thank you for your interest in contributing to **Surn**!

## Development Prerequisites

- **Go** `1.26.12+`
- **Node.js** `24+` (only needed for frontend build/test)
- **Git** and **Docker** (or OrbStack / Docker Desktop on macOS)

## Local Setup

```bash
git clone https://github.com/TolgaNogay/surn.git
cd surn
make dev
```

`make dev` starts the Go backend and Next.js frontend with live reload on `http://localhost:3000`.

## Running Tests & Verification

Before opening a pull request, please ensure all checks pass:

```bash
make test
```

`make test` runs:
1. `go vet ./cmd/... ./internal/...`
2. `go test -race ./cmd/... ./internal/...`
3. `cd web && npm run lint && npm test -- --run`

To check TypeScript types explicitly:

```bash
cd web && npx tsc --noEmit
```

## UI & Code Conventions

- Follow the guidelines in [`AGENTS.md`](AGENTS.md):
  - Use `ChoiceMenu` from `web/components/ui/choice-menu.tsx` for dropdowns instead of native `<select>`.
  - Use `Button` / `buttonVariants` and shared `menuPopup` / `menuRow` styles.
  - Preserve transitions and `prefers-reduced-motion` support.
- All user-facing strings must be localized across all 5 language files in `web/lang/` (`tr`, `en`, `de`, `fr`, `ko`). `web/lib/text.test.ts` enforces symmetric translation keys and rejects unused keys.
- Keep functions focused and include concise unit/integration tests for backend endpoints and UI flows.

## Pull Request Process

1. Fork the repository and create a feature branch from `main`.
2. Make your changes with tests and updated translations if UI text changed.
3. Verify `make test` passes cleanly.
4. Open a pull request describing the motivation, behavior changes, and verification steps.

## Contributor License Agreement (AGPL-3.0)

By submitting a contribution to this repository, you agree that your contribution is licensed under the **GNU Affero General Public License v3.0** ([`LICENSE`](LICENSE)) and does not grant rights to Surn trademarks ([`TRADEMARK.md`](TRADEMARK.md)).
