# Upstream patches

Hand-maintained pnpm patches, referenced through `patchedDependencies` in `pnpm-workspace.yaml`.
pnpm applies them with `git apply`, so the rationale lives here rather than inside the `.patch` file.

## Conventions

- Matching is controlled by the `patchedDependencies` key, not by the filename. Unversioned keys
  apply to whatever version the catalog resolves; a stale patch then fails `pnpm install` loudly.
  Exact-version keys (`@lisachandra/constant@0.3.0`, `@rbxts/tether@1.4.17`, `@rbxts/sift@0.0.11`,
  and the four `3.16.0-ts.1` entries) stop matching when the dependency moves, so their
  patch is silently dropped with no install error. A version in a filename alone does not pin
  matching (see `@rbxts/compiler-types`). Check the failing hunk or new version before widening
  context or re-pinning.
- Every patch gets an entry below: what it changes, why it is not upstreamed yet, and the invariant
  the repo depends on. Removing a patch means first proving nothing relies on it.

## `@isentinel__jest-roblox.patch`

Upstream: `@isentinel/jest-roblox` (catalog URL pins `0.4.13-fork.3`; exact-version
`patchedDependencies` key).

1. Guards the runner's `debug.loadmodule` polyfill behind `debug.loadmodule == nil`, because
   `r-engine` 0.33 provides a native `debug.loadmodule` (set-only) and overwriting it breaks the
   runner.
2. Passes `--load-module` to the `r-engine` invocation so module loading goes through the emulator's
   native support.

**Invariant:** The emulator lane launches `r-engine` with `--load-module` and does not clobber the
native `debug.loadmodule`; without the patch the suite either loses the module-load path or fails
inside the engine. The exact-version key stops matching on a runner bump, so update this entry and
re-validate the patch when upgrading `@isentinel/jest-roblox`.
**Re-validate when:** bumping `@isentinel/jest-roblox` or `r-engine`, or changing the emulator
runner's module loading or invocation flags.

## `@lisachandra__constant@0.3.0.patch`

Upstream: `@lisachandra/constant` (catalog `0.3.0`; `patchedDependencies` key is exact-version
pinned).

1. The published `0.3.0` package ships only compiled `out/`, built with `roblox-ts v3.0.0`. This patch
   rebuilds the 20 existing `out/` files with `@isentinel/roblox-ts v4.0.11` and adds the two new
   `replicationValidation` files (22 files total), plus repository-authored validation changes that
   do not exist in the published output. The guards have not been upstreamed; this repository has
   no newer `@lisachandra/constant` release containing them.
2. Adds `out/replicationValidation.luau` with `isBoundedSerializedConstant`, `isBoundedConstantUpdate`,
   and `isBoundedRegistration`: allowed-key checks, UTF-8 text bounds, finite numbers, dense arrays
   for tagged values, serialized-value bounds, a 128-definition registration cap, unique definition
   names, and bounded identity strings. `out/replication.luau` wires `isBoundedConstantUpdate` and
   `isBoundedRegistration` into both automatic and explicit replication sinks.
3. Adds a per-player `admitRequest` budget of 30 requests per second to both automatic and explicit
   update listeners, refuses replication outside Studio, and tracks client store ownership and
   per-player store limits; an approved update is recreated from the mirrored store before
   persistence and broadcast.

**Durable home:** The guards remain in this exact-version-pinned patch; no released
`@lisachandra/constant` version contains them. `scripts/constantGuards.test.mjs` (run by
`pnpm test:scripts`) fails if the installed package drops the validation module, bounded checks,
30-request budget, Studio-only gate, or store ownership/limits, or if the catalog pin, exact-version
patch key, patch file, and installed package version disagree.

**Bump procedure:**

1. Before changing the pin, check the target release for equivalent guards; do not delete this
   check without recording the upstream replacement here.
2. If keeping the patch, update the catalog pin and exact-version `patchedDependencies` key
   together, then rebase/rewrite the patch until `pnpm install` applies it cleanly.
3. Run `pnpm install` and `pnpm test:scripts`; the guard test must pass, or it must be updated
   together with an equivalent upstream guard surface while the patch is narrowed or removed.
4. Update this entry and confirm `pnpm-workspace.yaml` and this README agree before accepting the
   bump.

**Invariant:** Client-supplied registrations and updates are rejected before constructors, apply,
persistence, or broadcast unless they have only allowed keys, bounded text and serialized values,
and valid finite tagged arrays; a client cannot flood the replication handlers past 30 requests per
second, take over another player's store, or replicate outside Studio. Removing the patch drops
`replicationValidation.luau` and its guards from `@lisachandra/constant` consumers.
**Re-validate when:** bumping `@lisachandra/constant` from `0.3.0` (the exact-version-pinned
`patchedDependencies` key stops matching and the patch silently disappears with no `pnpm install`
failure), changing the constant protocol or replication surface, or changing the per-player budget
or Studio-only rule. After any bump, `pnpm test:scripts` fails if `out/replicationValidation.luau`,
the bounded checks, the 30-request budget, Studio-only gating, or client store ownership/limits
disappear; restore or re-pin the patch, or confirm equivalent upstream guards and update the guard
check.

## `@rbxts-js__expect@3.16.0-ts.1.patch`

Upstream: `@rbxts-js/expect` (exact-version-pinned key `3.16.0-ts.1`).

1. Replaces eager construction of every matcher variant for each `expect()` call with lazy `__index`
   matchers cached on first access, while keeping the shared error identity across matchers.
2. Makes `typeEquality` skip non-table values before inspecting metatables, avoiding errors from
   locked primitive metatables such as strings.

**Invariant:** Expectations allocate only the matchers a test accesses, and primitive type equality
cannot error by reading a locked metatable. Without the patch, every expectation builds ~672
closures and comparing primitives can throw.
**Re-validate when:** bumping the pinned `@rbxts-js/expect` version or changing matcher or
type-equality internals.

## `@rbxts-js__jest-mock@3.16.0-ts.1.patch`

Upstream: `@rbxts-js/jest-mock` (exact-version-pinned key `3.16.0-ts.1`).

1. Adds `mockResolvedValue`, `mockRejectedValue`, `mockResolvedValueOnce`, and
   `mockRejectedValueOnce` using `Promise`.
2. Declares `@rbxts-js/roblox-lua-promise` in `package.json` so that `Promise` resolves for the
   patched package.

**Invariant:** Async mock helpers exist and return resolved or rejected promises in tests. Without
the patch, those mock APIs are missing or cannot resolve `Promise`.
**Re-validate when:** bumping the pinned `@rbxts-js/jest-mock` version or changing the Promise
dependency.

## `@rbxts-js__jest-runner@3.16.0-ts.1.patch`

Upstream: `@rbxts-js/jest-runner` (exact-version-pinned key `3.16.0-ts.1`).

1. Removes the per-file `setImmediate` delay in `runTest.lua`, so a file's result returns without
   yielding a frame.
2. Drains `LogService.MessageOut` once at the end of `_createInBandTestRun` with `task.defer` after
   the test loop, instead of per file.

**Invariant:** Deferred test log output reaches the listener before it disconnects at run end,
without the per-file frame delay; this relies on `SignalBehavior = "Deferred"`. Removing the patch
restores roughly 700 ms of frame yields across 113 files and can drop queued test logs at teardown.
**Re-validate when:** bumping the pinned `@rbxts-js/jest-runner` version or changing runner log
capture or `SignalBehavior`.

## `@rbxts__jest-globals@3.16.0-ts.1.patch`

Upstream: `@rbxts/jest-globals` (exact-version-pinned key `3.16.0-ts.1`).

1. Parameterizes `Mock`, `SpyInstance`, `MockInstance`, and `MockContext` by the mocked function
   type rather than a `(T, Y)` pair; `jest.fn` accepts a function-type generic and `spyOn` preserves
   method `this`.
2. Adds `RuntimeArguments` so runtime `mock.calls` and `lastCall` include `this` only for specific
   method shapes, not callbacks or `this: void` functions.

**Invariant:** Callback and method mocks/spies typecheck with the correct `this` and argument tuple
recorded at runtime. Without the patch, method mocks and recorded call shapes fail typechecking.
**Re-validate when:** bumping the pinned `@rbxts/jest-globals` version or changing TypeScript or
the mock API.

## `@rbxts__compiler-types@3.0.0-types.0.patch`

Upstream: `@rbxts/compiler-types` (catalog dependency; the filename carries `3.0.0-types.0` but the
`patchedDependencies` key is unpinned).

1. Adds `Returns` and `Next` generic parameters to `Iterable`, `AsyncIterable`, `IterableIterator`,
   and `AsyncIterableIterator`, defaulting to `void`, `any`, and `undefined` as appropriate.

**Invariant:** Iterator and generator declarations accept return/next types and typecheck under the
repository TypeScript version; without the patch, usages fail typechecking. Because the key is
unpinned, a stale patch fails `pnpm install` loudly rather than disappearing.
**Re-validate when:** bumping `@rbxts/compiler-types` or TypeScript; check the failing hunk against
the new upstream declaration.

## `rbxts-transformer-flamework.patch`

Upstream: `rbxts-transformer-flamework` (catalog dependency; unpinned key).

1. `transformStatementList` tracks whether any statement changed and returns the original statement
   list when untouched; `transformFile` returns the original `SourceFile` when untouched.
2. Replaces the `isDiagnosticWithLocation` diagnostic filter with explicit `file`, `start`, and
   `length` guards.

**Invariant:** Unchanged files are not rewritten (avoiding unnecessary AST emit and source-map
churn), and diagnostics without source locations do not crash under the installed TypeScript
version. Removing the patch reintroduces both failure modes.
**Re-validate when:** bumping `rbxts-transformer-flamework` or TypeScript, or changing diagnostic
handling.

## `@rbxts__centurion.patch`

Upstream: `@rbxts/centurion` (catalog dependency; unpinned key).

1. Adds `out/shared/remotes/init.meta.json` declaring `{ "className": "Folder",
"ignoreUnknownInstances": true }`.

**Invariant:** The synced `shared/remotes` path is explicitly a `Folder` that tolerates runtime
remote instances; without the metadata, unknown-instance handling at that path can reject or remove
remotes. Re-validate when bumping centurion or changing its package layout.

## `@rbxts__log.patch`

Upstream: `@rbxts/log` (catalog `0.6.3`).

1. `Logger.Fatal` and `Log.Fatal` are typed `never` instead of `string`, so `rbxtsc` treats the call
   as terminating and call sites can drop unreachable `return`/`break` statements.
2. Adds `exports` for `.` and `./Core` (`out/init.lua`, `out/Core/init.lua`), needed for the
   `@rbxts/log/Core` imports in `packages/core/src/logger.ts`.
3. `Logger:Fatal` (compiled `out/Logger.lua`) fails closed when no sink is installed: `#self.sinks == 0`
   raises `error(rendered)` instead of returning, so the `never` return type holds even before
   `setupLogger()` runs (test harnesses, bootstrap, REPL). Without it, an unwired logger made every
   `Log.Fatal` guard a silent no-op.

**Invariant:** `Log.Fatal` returns only when a _non-halting_ sink handled the event.
`LogEventSFTOutputSink` (`packages/core/src/logger.ts`) halts: `LogService.Log` with `MessageError` throws
in-engine, the non-Roblox fallback calls `error()`, and the `out/Logger.lua` hunk above covers a logger
that was never wired. Levels below `Fatal` stay non-halting by design (`Error` is `pcall`ed so it records
instead of halting).

**Re-validate when:** bumping the catalog version, changing the sink (levels, `pcall` scope, fallback
writes), installing a custom logger whose `Fatal` sink returns instead of throwing, or dropping the
empty-sink guard above — in any of those cases `Log.Fatal` can return and code after it runs, so this
patch is lying.

## `@rbxts__serio.patch`

Upstream: `@rbxts/serio` (catalog dependency; unpinned key).

1. Adds the `[keyof T] extends [never] ? ["blob"]` metadata branch so empty or record object types
   serialize as blobs instead of falling through the wrong metadata branch.
2. Adds the full `exports` map for the root package and its subpaths.

**Invariant:** Empty/record types have valid serializer metadata, and `@rbxts/serio/*` subpath
imports resolve. Without the patch, empty-object metadata and subpath imports fail.
**Re-validate when:** bumping `@rbxts/serio` or changing the serializer metadata or export surface.

## `@rbxts__tether@1.4.17.patch`

Upstream: `@rbxts/tether` (exact-version-pinned key `1.4.17`).

1. Adds the full `exports` map for the root package and subpaths including `builtin-middlewares`,
   `emitters/*`, `logging`, `middleware`, `relayer`, `serdes`, `structs`, and `utility`.

**Invariant:** `@rbxts/tether/*` subpath imports resolve. The key is exact-version pinned, so a bump
silently drops the export map with no `pnpm install` failure; verify subpath imports after any bump.
**Re-validate when:** bumping `@rbxts/tether` or changing its package export layout.

## `@rbxts__sift@0.0.11.patch`

Upstream: `@rbxts/sift` (exact-version-pinned key `0.0.11`).

1. Adds `exports` for `.`, `./Array`, `./Dictionary`, and `./Util`.

**Invariant:** `@rbxts/sift/*` subpath imports resolve. The exact-version key means a bump silently
drops the export map; verify subpath imports after any bump.
**Re-validate when:** bumping `@rbxts/sift` or changing its package export layout.

## `@rbxts__boba.patch`

Upstream: `@rbxts/boba` (catalog dependency; unpinned key).

1. Adds `src/formatTable.luau` and formats table values in `quote` error output so validation
   failures show readable tables.
2. Corrects the `Result.ok` field declaration and the `Boba.match` method name, and marks static
   constructor/factory methods `this: void`.

**Invariant:** Boba failure messages render table values readably, and declarations match the
runtime API so static calls typecheck. Removing the patch degrades table error output and restores
declaration/typecheck mismatches.
**Re-validate when:** bumping `@rbxts/boba` or changing its formatting or public API declarations.
