@AGENTS.md

# RecoverFlow

Merchant operations console. npm workspaces: `apps/web` (Next.js 16, React 19, Tailwind 4) and `packages/` (`agents`, `core`, `jobs`, `pixel`, `shopify-app`). Prisma 5 on PostgreSQL; BullMQ jobs on Redis (`ioredis`). Local stack: `docker-compose.yml`; worker image: `Dockerfile.worker`.

## Commands

- `npm run dev` / `npm run build` — run for the `@recoverflow/web` workspace.
- `npm test` — Vitest on `tests/unit` and `tests/payback` only. `npm run test:e2e` — Playwright.
- `npm run lint`, `npm run type-check`.
- Data and evidence scripts run through `tsx scripts/*` (see `package.json`); the Razorpay and capture scripts call external services — ask before running them.

## Rules

- Next.js 16 has breaking changes: read `node_modules/next/dist/docs/` before using a Next API (see AGENTS.md above).
- `.env.example` documents required variables; never commit real values.
- This folder is not a git repository.

## Agents

- Features: `/feature` (planner → tdd-builder → test-runner → code-reviewer + `ecc:typescript-reviewer` and `ecc:react-reviewer`).
- Bugs: `/bugfix` (debugger → test-runner → code-reviewer). Before any deploy: `/secure`.
