# AGENTS.md — rbxts

## Project Overview

**`rbxts`** is a pnpm monorepo of reusable Roblox TypeScript packages created by **lisachandra**. The primary goal is to extract shared gameplay systems, UI components, and platform integrations from the game into versioned, publishable npm packages — so they can be composed across multiple Roblox games without copy-pasting.

> **Philosophy:** Build once, template everywhere. Each package exposes a stable API surface so games can pull in only what they need.

---

## Repository Structure

```
rbxts/
├── packages/
│   ├── types/          @lisachandra/types      — Global type declarations
│   ├── core/           @lisachandra/core       — Utilities, logger, store, schemas
│   ├── matter/         @lisachandra/matter     — ECS runtime (Matter), hooks, systems, items, replication
│   ├── ui/             @lisachandra/ui         — React UI components and hooks
│   ├── platform/       @lisachandra/platform   — Bootstrap, centurion commands, documents, teleporter
│   ├── react-template/ @lisachandra/react-template — Instance → React component generator
│   ├── react-router/   @lisachandra/react-router   — Client-side router for React Roblox
│   ├── test/           @lisachandra/test       — Test utilities and runtime helpers
├── test/               Per-package test suites and shared Jest config (test/<name>/)
├── scripts/            Build and hoisting scripts
├── docs/               Additional documentation
├── pnpm-workspace.yaml
├── tsconfig.json       Base tsconfig extending @isentinel/tsconfig/roblox
└── package.json        Root scripts (build, dev, release)
```

---

## Commit Attribution

AI commits MUST include:

```text
Co-Authored-By: (the agent's name and attribution byline)
```

## Agent Workflow

- **Branch policy:** ALWAYS work on local `main` in the primary checkout; do not create task branches unless explicitly requested or required by higher-priority tooling. Merge any required task branch back into local `main` before handoff. Sandcastle-managed issue/integration worktrees retain their assigned branches. Never switch a managed worktree to `main` or discard unrelated changes. Pushing still requires explicit authorization.
- Check matching GitHub issue/sub-issue when useful. Mention in plan and
  summary.
- Before changeset: check related changesets. Avoid duplicate.
- One commit may have many changesets when user-facing behaviors differ.
- After work: create/update issues for material follow-up. Do not bury follow-up
  in chat.
- Scratch and throwaway artifacts (reports, plans, one-off scripts) belong in `.tmp/`, which is
  gitignored. Do not commit them and do not leave them in tracked paths.

## Verification

- `pnpm typecheck`, `pnpm lint:fix`, `pnpm build`, `pnpm test`
- Report exact tests/tools run and blockers.

## Development Workflow

### Prerequisites

- **Node.js LTS** (managed via mise — see `mise.toml`)
- **pnpm** (managed via mise)
- **Rojo** `v7.7.0` (managed via mise)

### Common Commands

```bash
# Install dependencies
pnpm install

# Setup (install + build)
pnpm setup

# Build all packages and tests
pnpm build

# Build only packages (not tests)
pnpm build:packages

# Build only tests
pnpm build:test

# Build and watch (development)
pnpm dev

# Build only packages in watch mode
pnpm dev:packages

# Build only tests in watch mode
pnpm dev:test

# Lint / format / typecheck
pnpm lint
pnpm lint:fix
pnpm typecheck

# Serve with Rojo
pnpm serve

# Run tests
pnpm test

# Commit with commitlint conventions
pnpm commit

# Create a release (versioning + publish)
pnpm release
```

### Per-Package Commands

Each package supports:

```bash
cd packages/<name>
pnpm build    # Compile TypeScript → Luau (output to out/)
pnpm dev      # Watch mode
pnpm clean    # Remove out/
```

The agent issue runner lives in its own repository,
[`lisachandra/sandcastle`](https://github.com/lisachandra/sandcastle), and is consumed here from
npm as `@lisachandra/sandcastle`. It has no package directory in this workspace.

### Adding a New Package

1. Create `packages/<name>/` with `package.json`, `tsconfig.json`, `default.project.json`
2. Package name must follow `@lisachandra/<name>`
3. Add workspace dependency references (`"@lisachandra/types": "workspace:*"`)
4. Run `pnpm install` from root to link
5. Export maps in `package.json` should follow the `import`/`types` convention, pointing at compiled output under `out/` (e.g. `"./utils/x": { "import": "./out/utils/x.luau", "types": "./out/utils/x.d.ts" }`)

### Testing

- Tests use **Jest Roblox** (`@isentinel/jest-roblox`)
- Test helpers live in `test/`
- Shared Jest config: `jest.shared.ts`
- Per-package test configs in `test/<name>/jest.config.ts`
- Always use the most efficient test option:
    - selective tests: `pnpm --filter @lisachandra/test-<name> test --testPathPattern <pattern>`
    - all tests: `pnpm test`

### Versioning & Publishing

- Uses **Changesets** for versioning
- `pnpm version` — bump versions based on changeset files
- `pnpm release` — publish all changed packages to npm (public access)

---

## Key Architectural Patterns

### Package System (matter)

The `packages/` subsystem in matter provides a plugin-like architecture where game features can be composed as "packages" with dependency resolution. Each package can register components, systems, hooks, and network types.

### Replication (matter)

Server→client state replication is handled through built-in network types registered via the network registry.

### Items (matter)

Items are the core gameplay entity: they have definitions, a registry, serialization (Serio-based), network synchronization, and both client/server management systems. The item system handles tools, hotbar assignments, and inventory management.

### Bootstrap (platform)

The bootstrap module provides standardized client/server initialization sequences — starting Matter systems, and initializing platform services.

### Documents (platform)

Document-based data with JSON Schema validation for persisting player/entity data via data stores.

---

## Logging

- `@rbxts/log` is the only logging surface. `print`, `warn`, and `error` are used **only** inside
  `LogEventSFTOutputSink` (`packages/core/src/logger.ts`), which falls back to them outside Roblox;
  those call sites carry an `oxlint-disable-next-line` with a reason.
- Levels: `Log.Debug`/`Log.Verbose` for diagnostics, `Log.Info` for lifecycle events, `Log.Warn` for
  recoverable or degraded problems, `Log.Fatal` when control flow must stop.
- `Log.Fatal` is the halting level and is typed `never` (see `patches/README.md`), so delete
  unreachable code after it instead of adding `return`/`break` statements.
- Never wrap `Log.*` (or the sink's `LogService.Log`) in `pcall`; the sink owns error mapping.
- Enforced by the `project/logging` block in `oxlint.config.ts`.

## Upstream patches

- `patches/*.patch` are hand-maintained pnpm patches (see `patchedDependencies` in
  `pnpm-workspace.yaml`). Read `patches/README.md` before bumping a patched dependency: it records
  why each patch exists and the invariants the repo depends on.

## References

- `docs/agents/coding-standards.md` — TSDoc, interface design, error/logging policy, testing style.
- `docs/agents/release.md` — Changesets rules, bump policy, the manual release workflow.
- `docs/agents/testing-apis.md` — how to verify a change (repo checks, Jest Roblox, Studio APIs).
- `docs/agents/issue-tracker.md` — issue metadata contract, wayfinding maps/tickets.
- `docs/agents/triage-labels.md` — label vocabulary and the state labels: exactly one of
  `ready-for-agent`, `ready-for-human`, or `wayfinder:<type>` per issue.
- `docs/agents/domain.md` — where domain vocabulary lives and how to treat shipped contracts.
- `patches/README.md` — why each pnpm patch exists and the invariants behind it.

## Naming Conventions

- Package names: `@lisachandra/<name>`
- Workspace references: `workspace:*`
- Catalog versions: `catalog:` (managed centrally in `pnpm-workspace.yaml`)

---

## Owner

**lisachandra** <lisachandra@proton.me>
GitHub: https://github.com/lisachandra/rbxts
License: MIT
